//! Tauri command handlers. Each one validates its inputs on the Rust side. The UI only sends typed requests.

use crate::app_info::{self, AppInfo};
use crate::download::{download_verified, DownloadSpec};
use crate::error::{invalid, io_error, CmdError};
use crate::java::{self, Candidate, JavaProbe};
use crate::runtime;
use crate::launch::{self, LaunchStarted};
use crate::paths::{profile_data_dir, profile_work_dir, roots, valid_profile_id, valid_version_key, version_dir, Roots};
use crate::profiles::{self, Profile, Store, DEFAULT_MEMORY_MB};
use crate::releases::{cache_path, fetch_releases, http_client, read_cache, write_cache, Channel, ReleaseList};
use crate::state::{lock, push_log, AppState};
use crate::versions::{self, InstalledVersion, JAR_NAME};
use serde::Serialize;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppPaths {
    pub data_dir: String,
    pub config_dir: String,
    pub cache_dir: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct DownloadEvent {
    key: String,
    phase: &'static str,
    received: u64,
    total: Option<u64>,
    error: Option<CmdError>,
}

fn utf8(path: &Path) -> Result<String, CmdError> {
    path.to_str()
        .map(str::to_owned)
        .ok_or_else(|| CmdError::new("paths", "path is not valid UTF-8"))
}

fn now_secs() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn channel_of_key(key: &str) -> Option<Channel> {
    if key.starts_with("stable-") {
        Some(Channel::Stable)
    } else if key.starts_with("be-") {
        Some(Channel::BleedingEdge)
    } else {
        None
    }
}

// ---------- app, paths, java ----------

#[tauri::command]
pub fn get_app_info(app: AppHandle) -> AppInfo {
    let version = app.package_info().version.to_string();
    let exe = std::env::current_exe().ok();
    app_info::collect(&version, exe.as_deref(), std::env::var_os("APPIMAGE").is_some())
}

#[tauri::command]
pub fn get_paths(app: AppHandle) -> Result<AppPaths, CmdError> {
    let r = roots(&app)?;
    Ok(AppPaths {
        data_dir: utf8(&r.data)?,
        config_dir: utf8(&r.config)?,
        cache_dir: utf8(&r.cache)?,
    })
}

#[tauri::command]
pub async fn detect_java(app: AppHandle) -> Result<Vec<JavaProbe>, CmdError> {
    let managed = runtime::managed_java(&roots(&app)?.data);
    tauri::async_runtime::spawn_blocking(move || {
        let mut candidates: Vec<Candidate> = Vec::new();
        if let Some(path) = managed.filter(|p| p.is_file()) {
            candidates.push(Candidate { path, source: "MANAGED" });
        }
        candidates.extend(java::candidates(std::env::var_os("JAVA_HOME"), std::env::var_os("PATH")));
        java::detect(&candidates)
    })
    .await
    .map_err(|e| CmdError::new("internal", e.to_string()))
}

// ---------- game versions ----------

/// How long a saved release list is used without asking GitHub again. Unauthenticated GitHub API
/// access is limited per IP, so repeated screen opens must not spend requests.
const CACHE_TTL: std::time::Duration = std::time::Duration::from_secs(15 * 60);

fn cache_is_fresh(path: &Path) -> bool {
    std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.elapsed().ok())
        .map(|age| age < CACHE_TTL)
        .unwrap_or(false)
}

/// Returns the release list. `force` is set only by the user's Refresh action.
#[tauri::command]
pub async fn list_releases(app: AppHandle, channel: String, force: bool) -> Result<ReleaseList, CmdError> {
    let ch = Channel::parse(&channel).ok_or_else(|| invalid("unknown channel"))?;
    let r = roots(&app)?;
    let cache = cache_path(&r.cache, ch);
    if !force && cache_is_fresh(&cache) {
        if let Some(items) = read_cache(&cache) {
            return Ok(ReleaseList { items, from_cache: true, error: None });
        }
    }
    match fetch_releases(ch).await {
        Ok(items) => {
            let _ = write_cache(&cache, &items);
            Ok(ReleaseList { items, from_cache: false, error: None })
        }
        Err(e) => match read_cache(&cache) {
            Some(items) => Ok(ReleaseList { items, from_cache: true, error: Some(e) }),
            None => Err(e),
        },
    }
}

#[tauri::command]
pub fn list_installed(app: AppHandle) -> Result<Vec<InstalledVersion>, CmdError> {
    let r = roots(&app)?;
    Ok(versions::list_installed(&r.data))
}

#[tauri::command]
pub async fn install_version(
    app: AppHandle,
    state: State<'_, AppState>,
    key: String,
) -> Result<InstalledVersion, CmdError> {
    if !valid_version_key(&key) {
        return Err(invalid("invalid version key"));
    }
    let channel = channel_of_key(&key).ok_or_else(|| invalid("unknown channel in version key"))?;
    let r = roots(&app)?;
    if versions::list_installed(&r.data).iter().any(|v| v.key == key) {
        return Err(CmdError::new("already-installed", "this version is already installed"));
    }
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut slot = lock(&state.download)?;
        if slot.is_some() {
            return Err(CmdError::new("download-busy", "another download is already running"));
        }
        *slot = Some(cancel.clone());
    }
    let result = install_inner(&app, &r, channel, &key, &cancel).await;
    if let Ok(mut slot) = state.download.lock() {
        *slot = None;
    }
    let (phase, error) = match &result {
        Ok(_) => ("done", None),
        Err(e) if e.code == "cancelled" => ("cancelled", None),
        Err(e) => ("failed", Some(e.clone())),
    };
    let _ = app.emit(
        "download-progress",
        DownloadEvent { key: key.clone(), phase, received: 0, total: None, error },
    );
    result
}

async fn install_inner(
    app: &AppHandle,
    r: &Roots,
    channel: Channel,
    key: &str,
    cancel: &AtomicBool,
) -> Result<InstalledVersion, CmdError> {
    let cache = cache_path(&r.cache, channel);
    let fresh = if cache_is_fresh(&cache) { read_cache(&cache) } else { None };
    let items = match fresh {
        Some(items) => items,
        None => match fetch_releases(channel).await {
            Ok(items) => {
                let _ = write_cache(&cache, &items);
                items
            }
            Err(e) => read_cache(&cache).ok_or(e)?,
        },
    };
    let entry = items
        .into_iter()
        .find(|i| i.key == key)
        .ok_or_else(|| CmdError::new("release-not-found", "this release is not in the current list"))?;
    let sha = entry
        .sha256
        .clone()
        .ok_or_else(|| CmdError::new("no-checksum", "the release has no published SHA-256; installation is refused"))?;
    let dest_dir = version_dir(&r.data, key);
    let spec = DownloadSpec {
        url: entry.jar_url.clone(),
        size: entry.size,
        sha256: sha.clone(),
        dest_dir: dest_dir.clone(),
        file_name: JAR_NAME.to_string(),
    };
    let client = http_client()?;
    let emitter = app.clone();
    let key_owned = key.to_string();
    let progress = move |received: u64, total: Option<u64>| {
        let _ = emitter.emit(
            "download-progress",
            DownloadEvent { key: key_owned.clone(), phase: "downloading", received, total, error: None },
        );
    };
    download_verified(&client, &spec, cancel, &progress).await?;
    let meta = versions::meta_from_release(&entry, sha, now_secs());
    versions::write_meta(&dest_dir, &meta)?;
    Ok(meta)
}

/// Downloads the managed Java 17 runtime. Uses the same download slot and progress event as game downloads.
#[tauri::command]
pub async fn install_java(app: AppHandle, state: State<'_, AppState>) -> Result<JavaProbe, CmdError> {
    let r = roots(&app)?;
    if !lock(&state.running)?.is_empty() {
        return Err(CmdError::new("profile-busy", "stop the game before installing Java"));
    }
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut slot = lock(&state.download)?;
        if slot.is_some() {
            return Err(CmdError::new("download-busy", "another download is already running"));
        }
        *slot = Some(cancel.clone());
    }
    let key = format!("java-{}", runtime::MAJOR);
    let result = install_java_inner(&app, &r.data, &key, &cancel).await;
    if let Ok(mut slot) = state.download.lock() {
        *slot = None;
    }
    let (phase, error) = match &result {
        Ok(_) => ("done", None),
        Err(e) if e.code == "cancelled" => ("cancelled", None),
        Err(e) => ("failed", Some(e.clone())),
    };
    let _ = app.emit(
        "download-progress",
        DownloadEvent { key, phase, received: 0, total: None, error },
    );
    result
}

async fn install_java_inner(
    app: &AppHandle,
    data: &Path,
    key: &str,
    cancel: &AtomicBool,
) -> Result<JavaProbe, CmdError> {
    let client = http_client()?;
    let emitter = app.clone();
    let k = key.to_string();
    let progress = move |received: u64, total: Option<u64>| {
        let _ = emitter.emit(
            "download-progress",
            DownloadEvent { key: k.clone(), phase: "downloading", received, total, error: None },
        );
    };
    let archive = runtime::download_archive(&client, data, cancel, &progress).await?;
    let data_owned = data.to_path_buf();
    let java = tauri::async_runtime::spawn_blocking(move || runtime::finish_install(&data_owned, &archive))
        .await
        .map_err(|e| CmdError::new("internal", e.to_string()))??;
    let probe = java::probe(&Candidate { path: java, source: "MANAGED" });
    match probe.major {
        Some(m) if m >= runtime::MAJOR => Ok(probe),
        _ => Err(CmdError::new("runtime-invalid", "the installed Java did not pass the version check")),
    }
}

#[tauri::command]
pub fn cancel_download(state: State<'_, AppState>) -> Result<(), CmdError> {
    if let Some(flag) = lock(&state.download)?.as_ref() {
        flag.store(true, Ordering::SeqCst);
    }
    Ok(())
}

#[tauri::command]
pub fn delete_version(app: AppHandle, state: State<'_, AppState>, key: String) -> Result<(), CmdError> {
    if !valid_version_key(&key) {
        return Err(invalid("invalid version key"));
    }
    let r = roots(&app)?;
    if lock(&state.download)?.is_some() {
        return Err(CmdError::new("download-busy", "wait for the current download to finish"));
    }
    let store = profiles::load(&r)?;
    if store.profiles.iter().any(|p| p.version_key.as_deref() == Some(key.as_str())) {
        return Err(CmdError::new(
            "version-in-use",
            "a profile uses this version; switch that profile to another version first",
        ));
    }
    let dir = version_dir(&r.data, &key);
    if !dir.exists() {
        return Err(CmdError::new("not-installed", "this version is not installed"));
    }
    std::fs::remove_dir_all(&dir).map_err(io_error)
}

// ---------- profiles ----------

#[tauri::command]
pub fn list_profiles(app: AppHandle) -> Result<Store, CmdError> {
    let r = roots(&app)?;
    profiles::load(&r)
}

#[tauri::command]
pub fn create_profile(app: AppHandle, state: State<'_, AppState>, name: String) -> Result<Store, CmdError> {
    let r = roots(&app)?;
    let name = profiles::normalize_name(&name)?;
    let _guard = lock(&state.store_lock)?;
    let mut store = profiles::load(&r)?;
    let candidate = Profile {
        id: profiles::new_profile_id(),
        name,
        version_key: None,
        java_path: None,
        memory_mb: DEFAULT_MEMORY_MB,
        extra_jvm_args: vec![],
    };
    let validated = profiles::validate(&candidate, &store.profiles)?;
    profiles::ensure_profile_dirs(&r.data, &validated.id)?;
    if store.active_profile_id.is_none() {
        store.active_profile_id = Some(validated.id.clone());
    }
    store.profiles.push(validated);
    profiles::save(&r, &store)?;
    Ok(store)
}

#[tauri::command]
pub fn update_profile(app: AppHandle, state: State<'_, AppState>, profile: Profile) -> Result<Store, CmdError> {
    if !valid_profile_id(&profile.id) {
        return Err(invalid("invalid profile id"));
    }
    let r = roots(&app)?;
    let _guard = lock(&state.store_lock)?;
    let mut store = profiles::load(&r)?;
    if lock(&state.running)?.contains_key(&profile.id) {
        return Err(CmdError::new("profile-busy", "stop the game before changing this profile"));
    }
    let idx = store
        .profiles
        .iter()
        .position(|p| p.id == profile.id)
        .ok_or_else(|| CmdError::new("profile-not-found", "profile not found"))?;
    let others: Vec<Profile> = store.profiles.iter().filter(|p| p.id != profile.id).cloned().collect();
    let validated = profiles::validate(&profile, &others)?;
    if let Some(key) = &validated.version_key {
        if !versions::list_installed(&r.data).iter().any(|v| &v.key == key) {
            return Err(CmdError::new("version-missing", "the selected game version is not installed"));
        }
    }
    store.profiles[idx] = validated;
    profiles::save(&r, &store)?;
    Ok(store)
}

/// Deletes the profile entry. Its data folder is kept on disk, so saves are never removed by accident.
#[tauri::command]
pub fn delete_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    confirmed: bool,
) -> Result<Store, CmdError> {
    if !valid_profile_id(&id) {
        return Err(invalid("invalid profile id"));
    }
    if !confirmed {
        return Err(CmdError::new("confirmation-required", "deleting a profile must be confirmed"));
    }
    let r = roots(&app)?;
    let _guard = lock(&state.store_lock)?;
    let mut store = profiles::load(&r)?;
    if lock(&state.running)?.contains_key(&id) {
        return Err(CmdError::new("profile-busy", "stop the game before deleting this profile"));
    }
    if store.profiles.len() <= 1 {
        return Err(invalid("the last profile cannot be deleted"));
    }
    store.profiles.retain(|p| p.id != id);
    if store.active_profile_id.as_deref() == Some(id.as_str()) {
        store.active_profile_id = store.profiles.first().map(|p| p.id.clone());
    }
    profiles::save(&r, &store)?;
    Ok(store)
}

#[tauri::command]
pub fn set_active_profile(app: AppHandle, state: State<'_, AppState>, id: String) -> Result<Store, CmdError> {
    let r = roots(&app)?;
    let _guard = lock(&state.store_lock)?;
    let mut store = profiles::load(&r)?;
    if !store.profiles.iter().any(|p| p.id == id) {
        return Err(CmdError::new("profile-not-found", "profile not found"));
    }
    store.active_profile_id = Some(id);
    profiles::save(&r, &store)?;
    Ok(store)
}

// ---------- launch and logs ----------

#[tauri::command]
pub async fn launch_profile(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<LaunchStarted, CmdError> {
    if !valid_profile_id(&id) {
        return Err(invalid("invalid profile id"));
    }
    let r = roots(&app)?;
    let store = profiles::load(&r)?;
    let profile = store
        .profiles
        .iter()
        .find(|p| p.id == id)
        .cloned()
        .ok_or_else(|| CmdError::new("profile-not-found", "profile not found"))?;
    let key = profile
        .version_key
        .clone()
        .ok_or_else(|| CmdError::new("version-missing", "choose an installed game version for this profile"))?;
    let jar = version_dir(&r.data, &key).join(JAR_NAME);
    if !jar.is_file() {
        return Err(CmdError::new("version-missing", "the game version is not installed"));
    }
    if lock(&state.running)?.contains_key(&id) {
        return Err(CmdError::new("profile-busy", "this profile is already running"));
    }
    let java_profile = profile.clone();
    let java_key = key.clone();
    let managed = runtime::managed_java(&r.data);
    let java_path = tauri::async_runtime::spawn_blocking(move || launch::resolve_java(&java_profile, &java_key, managed))
        .await
        .map_err(|e| CmdError::new("internal", e.to_string()))??;

    let data_dir = profile_data_dir(&r.data, &id);
    let work_dir = profile_work_dir(&r.data, &id);
    std::fs::create_dir_all(&data_dir).map_err(io_error)?;
    std::fs::create_dir_all(&work_dir).map_err(io_error)?;
    launch::start(&profile, &java_path, &jar, &data_dir, &work_dir, &state.running, &state.logs)
}

#[tauri::command]
pub fn run_status(state: State<'_, AppState>, id: String) -> Result<Option<u32>, CmdError> {
    Ok(lock(&state.running)?.get(&id).copied().filter(|pid| *pid != 0))
}

#[tauri::command]
pub fn get_logs(state: State<'_, AppState>) -> Result<Vec<String>, CmdError> {
    Ok(lock(&state.logs)?.iter().cloned().collect())
}

#[tauri::command]
pub fn clear_logs(state: State<'_, AppState>) -> Result<(), CmdError> {
    lock(&state.logs)?.clear();
    push_log(&state.logs, "[launcher] log cleared");
    Ok(())
}

