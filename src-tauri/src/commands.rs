//! Tauri command handlers. Each one validates its inputs and returns a plain
//! serialisable result or a string error that the UI shows.

use crate::app_info::{self, AppInfo};
use crate::java::{self, JavaProbe};
use serde::Serialize;
use std::path::Path;
use tauri::{AppHandle, Manager};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppPaths {
    pub data_dir: String,
    pub config_dir: String,
    pub cache_dir: String,
}

fn utf8(path: &Path) -> Result<String, String> {
    path.to_str()
        .map(str::to_owned)
        .ok_or_else(|| "path is not valid UTF-8; it cannot be shown or used safely yet".to_string())
}

#[tauri::command]
pub fn get_app_info(app: AppHandle) -> AppInfo {
    let version = app.package_info().version.to_string();
    let exe = std::env::current_exe().ok();
    app_info::collect(&version, exe.as_deref(), std::env::var_os("APPIMAGE").is_some())
}

#[tauri::command]
pub fn get_paths(app: AppHandle) -> Result<AppPaths, String> {
    let resolver = app.path();
    let data = resolver.app_data_dir().map_err(|e| e.to_string())?;
    let config = resolver.app_config_dir().map_err(|e| e.to_string())?;
    let cache = resolver.app_cache_dir().map_err(|e| e.to_string())?;
    Ok(AppPaths {
        data_dir: utf8(&data)?,
        config_dir: utf8(&config)?,
        cache_dir: utf8(&cache)?,
    })
}

/// Runs `java -version` for each candidate on a blocking thread, so the UI stays responsive.
#[tauri::command]
pub async fn detect_java() -> Result<Vec<JavaProbe>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let candidates = java::candidates(
            std::env::var_os("JAVA_HOME"),
            std::env::var_os("PATH"),
        );
        java::detect(&candidates)
    })
    .await
    .map_err(|e| e.to_string())
}
