//! Managed Java runtime: Eclipse Temurin 17 JRE, downloaded only after the user asks for it.
//! Source: github.com/adoptium/temurin17-binaries (GPLv2 with Classpath Exception; see THIRD_PARTY_NOTICES.md).
//! The archive is checked against the SHA-256 digest from GitHub release metadata, then extracted by this
//! process. No installer runs, no PowerShell, no administrator rights are needed.

use crate::download::{download_verified, DownloadSpec, Progress};
use crate::error::{io_error, CmdError};
use crate::releases::{http_client, http_status_error, network_error, parse_digest};
use std::fs::{self, File};
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::AtomicBool;

pub const MAJOR: u32 = 17;
const REPO: &str = "adoptium/temurin17-binaries";
/// Built-in fallback used when the GitHub API cannot be reached (for example, the per-IP rate limit).
/// Digest and size come from the same GitHub release. Update together with a launcher release.
const PINNED_TAG: &str = "jdk-17.0.21.1%2B2";
const PINNED_WINDOWS: (&str, &str, u64) = (
    "OpenJDK17U-jre_x64_windows_hotspot_17.0.21.1_2.zip",
    "739d8f2fd286dc2736d55cc8c9260980baefd275ad48cda242335bb0f08e0795",
    43_874_958,
);
const PINNED_LINUX: (&str, &str, u64) = (
    "OpenJDK17U-jre_x64_linux_hotspot_17.0.21.1_2.tar.gz",
    "5a092a0bc21de4c3d855480edd7945be9cfe157b38cdb84dac280511893bb009",
    46_737_725,
);

const MAX_ENTRIES: usize = 20_000;
const MAX_TOTAL_BYTES: u64 = 1024 * 1024 * 1024;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RuntimeAsset {
    pub name: String,
    pub url: String,
    pub size: u64,
    pub sha256: String,
}

/// (os key used in Temurin file names, archive extension) for the systems MiNdi supports.
pub fn platform() -> Option<(&'static str, &'static str)> {
    if cfg!(all(windows, target_arch = "x86_64")) {
        Some(("windows", "zip"))
    } else if cfg!(all(target_os = "linux", target_arch = "x86_64")) {
        Some(("linux", "tar.gz"))
    } else {
        None
    }
}

pub fn runtime_dir(data: &Path) -> PathBuf {
    data.join("runtime").join(format!("temurin-{MAJOR}"))
}

pub fn java_exe(dir: &Path) -> PathBuf {
    dir.join("bin").join(if cfg!(windows) { "java.exe" } else { "java" })
}

pub fn managed_java(data: &Path) -> Option<PathBuf> {
    let p = java_exe(&runtime_dir(data));
    p.is_file().then_some(p)
}

/// Chooses the JRE asset for one OS from a GitHub release JSON object. Returns None if no asset matches.
pub fn pick_asset(release: &serde_json::Value, os: &str, ext: &str) -> Option<RuntimeAsset> {
    let prefix = format!("OpenJDK{MAJOR}U-jre_x64_{os}_hotspot_");
    let suffix = format!(".{ext}");
    for a in release.get("assets")?.as_array()? {
        let name = a.get("name")?.as_str()?;
        if !name.starts_with(&prefix) || !name.ends_with(&suffix) {
            continue;
        }
        let url = a.get("browser_download_url")?.as_str()?.to_string();
        let sha256 = parse_digest(a.get("digest")?.as_str()?)?;
        let size = a.get("size")?.as_u64()?;
        return Some(RuntimeAsset { name: name.to_string(), url, size, sha256 });
    }
    None
}

fn pinned(os: &str) -> Option<RuntimeAsset> {
    let (name, sha256, size) = match os {
        "windows" => PINNED_WINDOWS,
        "linux" => PINNED_LINUX,
        _ => return None,
    };
    Some(RuntimeAsset {
        name: name.to_string(),
        url: format!("https://github.com/{REPO}/releases/download/{PINNED_TAG}/{name}"),
        size,
        sha256: sha256.to_string(),
    })
}

/// Asks the GitHub API for the latest Temurin release. Falls back to the built-in asset on any failure.
pub async fn resolve_asset(client: &reqwest::Client) -> Result<RuntimeAsset, CmdError> {
    let (os, ext) = platform().ok_or_else(|| {
        CmdError::new("runtime-unsupported", "there is no prebuilt Java for this system")
    })?;
    let api = format!("https://api.github.com/repos/{REPO}/releases/latest");
    let fetched: Result<serde_json::Value, CmdError> = async {
        let resp = client.get(&api).send().await.map_err(network_error)?;
        if !resp.status().is_success() {
            return Err(http_status_error(resp.status(), resp.headers()));
        }
        let bytes = resp.bytes().await.map_err(network_error)?;
        serde_json::from_slice(&bytes).map_err(|_| CmdError::new("invalid-release", "unreadable release data"))
    }
    .await;
    if let Some(asset) = fetched.ok().and_then(|v| pick_asset(&v, os, ext)) {
        return Ok(asset);
    }
    pinned(os).ok_or_else(|| CmdError::new("runtime-unsupported", "there is no prebuilt Java for this system"))
}

/// Resolves and downloads the JRE archive into data/runtime/downloads. Verified by SHA-256 before it returns.
pub async fn download_archive(
    client: &reqwest::Client,
    data: &Path,
    cancel: &AtomicBool,
    progress: Progress<'_>,
) -> Result<PathBuf, CmdError> {
    let asset = resolve_asset(client).await?;
    let spec = DownloadSpec {
        url: asset.url.clone(),
        size: asset.size,
        sha256: asset.sha256.clone(),
        dest_dir: data.join("runtime").join("downloads"),
        file_name: asset.name.clone(),
    };
    download_verified(client, &spec, cancel, progress).await
}

fn unsafe_archive() -> CmdError {
    CmdError::new("unsafe-archive", "the Java archive contains unsafe paths; nothing was installed")
}

fn bad_archive() -> CmdError {
    CmdError::new("bad-archive", "the Java archive is damaged; nothing was installed")
}

/// Extracts a verified archive into `staging`, then moves the folder that contains bin/java into place.
/// The previous runtime is replaced only after the new one is extracted.
pub fn finish_install(data: &Path, archive: &Path) -> Result<PathBuf, CmdError> {
    let rt = data.join("runtime");
    let staging = rt.join(format!("temurin-{MAJOR}.staging"));
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(&staging).map_err(io_error)?;
    let extracted = extract(archive, &staging).and_then(|_| {
        find_java_root(&staging).ok_or_else(|| {
            CmdError::new("runtime-invalid", "the downloaded archive does not contain a Java runtime")
        })
    });
    let root = match extracted {
        Ok(root) => root,
        Err(e) => {
            let _ = fs::remove_dir_all(&staging);
            return Err(e);
        }
    };
    let target = runtime_dir(data);
    let _ = fs::remove_dir_all(&target);
    fs::rename(&root, &target).map_err(io_error)?;
    let _ = fs::remove_dir_all(&staging);
    let _ = fs::remove_file(archive);
    Ok(target)
}

fn find_java_root(staging: &Path) -> Option<PathBuf> {
    if java_exe(staging).is_file() {
        return Some(staging.to_path_buf());
    }
    for entry in fs::read_dir(staging).ok()?.flatten() {
        let p = entry.path();
        if p.is_dir() && java_exe(&p).is_file() {
            return Some(p);
        }
    }
    None
}

pub fn extract(archive: &Path, dest: &Path) -> Result<(), CmdError> {
    let name = archive.to_string_lossy();
    if name.ends_with(".zip") {
        extract_zip(archive, dest)
    } else if name.ends_with(".tar.gz") {
        extract_tar_gz(archive, dest)
    } else {
        Err(CmdError::new("bad-archive", "unsupported archive type"))
    }
}

pub fn extract_zip(archive: &Path, dest: &Path) -> Result<(), CmdError> {
    let file = File::open(archive).map_err(io_error)?;
    let mut zip = zip::ZipArchive::new(file).map_err(|_| bad_archive())?;
    if zip.len() > MAX_ENTRIES {
        return Err(unsafe_archive());
    }
    let mut total: u64 = 0;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i).map_err(|_| bad_archive())?;
        // enclosed_name() rejects absolute paths and any ".." component.
        let rel = entry.enclosed_name().ok_or_else(unsafe_archive)?;
        let out = dest.join(rel);
        if entry.is_dir() {
            fs::create_dir_all(&out).map_err(io_error)?;
            continue;
        }
        total = total.saturating_add(entry.size());
        if total > MAX_TOTAL_BYTES {
            return Err(unsafe_archive());
        }
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(io_error)?;
        }
        let mut f = File::create(&out).map_err(io_error)?;
        io::copy(&mut entry, &mut f).map_err(io_error)?;
        if let Some(mode) = entry.unix_mode() {
            apply_mode(&out, mode)?;
        }
    }
    Ok(())
}

#[cfg(unix)]
fn apply_mode(path: &Path, mode: u32) -> Result<(), CmdError> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(mode & 0o777)).map_err(io_error)
}

#[cfg(not(unix))]
fn apply_mode(_path: &Path, _mode: u32) -> Result<(), CmdError> {
    Ok(())
}

/// A symlink target must be relative and must not climb out of the runtime folder.
fn safe_link_target(target: &Path) -> bool {
    !target.is_absolute() && target.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
}

pub fn extract_tar_gz(archive: &Path, dest: &Path) -> Result<(), CmdError> {
    let file = File::open(archive).map_err(io_error)?;
    let mut tar = tar::Archive::new(flate2::read::GzDecoder::new(file));
    let entries = tar.entries().map_err(|_| bad_archive())?;
    for (count, entry) in entries.enumerate() {
        if count >= MAX_ENTRIES {
            return Err(unsafe_archive());
        }
        let mut e = entry.map_err(|_| bad_archive())?;
        let kind = e.header().entry_type();
        if kind.is_hard_link() {
            return Err(unsafe_archive());
        }
        if kind.is_symlink() {
            let target = e.link_name().map_err(|_| bad_archive())?.ok_or_else(unsafe_archive)?;
            if !safe_link_target(&target) {
                return Err(unsafe_archive());
            }
        }
        // unpack_in() returns Ok(false) for entries whose path would leave `dest`.
        if !e.unpack_in(dest).map_err(io_error)? {
            return Err(unsafe_archive());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn temp(name: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("mindi-rt-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sample_release() -> serde_json::Value {
        serde_json::json!({
            "assets": [
                {"name": "OpenJDK17U-jre_x64_windows_hotspot_17.0.21.1_2.msi", "size": 1, "digest": "sha256:89a157f3e24fc4ef1e0783460a54d24669e2d779c6dc0f3b12b6ea1c7662dc9c", "browser_download_url": "https://github.com/x/msi"},
                {"name": "OpenJDK17U-jre_x64_windows_hotspot_17.0.21.1_2.zip.sha256.txt", "size": 117, "digest": "sha256:6b5f8c74cbc3947b7038140ff92db6ce739b9dbc387766d69f6b6317d47aeee2", "browser_download_url": "https://github.com/x/txt"},
                {"name": "OpenJDK17U-jre_x64_alpine-linux_hotspot_17.0.21.1_2.tar.gz", "size": 46417416, "digest": "sha256:99fabb8e2517861fbbf1fc26103ee62240ec693340c4c7a812f7043e82acb203", "browser_download_url": "https://github.com/x/alpine"},
                {"name": "OpenJDK17U-jre_x64_windows_hotspot_17.0.21.1_2.zip", "size": 43874958, "digest": "sha256:739d8f2fd286dc2736d55cc8c9260980baefd275ad48cda242335bb0f08e0795", "browser_download_url": "https://github.com/x/zip"}
            ]
        })
    }

    #[test]
    fn picks_the_jre_archive_not_the_checksum_or_installer() {
        let a = pick_asset(&sample_release(), "windows", "zip").unwrap();
        assert_eq!(a.name, "OpenJDK17U-jre_x64_windows_hotspot_17.0.21.1_2.zip");
        assert_eq!(a.size, 43_874_958);
        assert_eq!(a.sha256, "739d8f2fd286dc2736d55cc8c9260980baefd275ad48cda242335bb0f08e0795");
        assert!(pick_asset(&sample_release(), "linux", "tar.gz").is_none());
    }

    #[test]
    fn pinned_assets_are_github_https_urls() {
        for os in ["windows", "linux"] {
            let a = pinned(os).unwrap();
            assert!(a.url.starts_with("https://github.com/adoptium/temurin17-binaries/releases/download/"));
            assert_eq!(a.sha256.len(), 64);
        }
    }

    #[test]
    fn zip_extraction_writes_inside_destination() {
        let dir = temp("zip-ok");
        let zip_path = dir.join("jre.zip");
        {
            let f = File::create(&zip_path).unwrap();
            let mut w = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            w.add_directory("jdk-17-jre/", opts).unwrap();
            w.start_file("jdk-17-jre/bin/java.exe", opts).unwrap();
            w.write_all(b"x").unwrap();
            w.finish().unwrap();
        }
        let out = dir.join("out");
        fs::create_dir_all(&out).unwrap();
        extract_zip(&zip_path, &out).unwrap();
        assert!(out.join("jdk-17-jre").join("bin").join("java.exe").is_file());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn zip_path_traversal_is_rejected() {
        let dir = temp("zip-evil");
        let zip_path = dir.join("evil.zip");
        {
            let f = File::create(&zip_path).unwrap();
            let mut w = zip::ZipWriter::new(f);
            let opts = zip::write::SimpleFileOptions::default();
            w.start_file("../escape.txt", opts).unwrap();
            w.write_all(b"x").unwrap();
            w.finish().unwrap();
        }
        let out = dir.join("out");
        fs::create_dir_all(&out).unwrap();
        let err = extract_zip(&zip_path, &out).unwrap_err();
        assert_eq!(err.code, "unsafe-archive");
        assert!(!dir.join("escape.txt").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn tar_symlink_escaping_destination_is_rejected() {
        let dir = temp("tar-evil");
        let tgz = dir.join("evil.tar.gz");
        {
            let gz = flate2::write::GzEncoder::new(File::create(&tgz).unwrap(), flate2::Compression::fast());
            let mut b = tar::Builder::new(gz);
            let mut h = tar::Header::new_gnu();
            h.set_entry_type(tar::EntryType::Symlink);
            h.set_size(0);
            h.set_mode(0o777);
            b.append_link(&mut h, "jdk/lib/passwd", "/etc/passwd").unwrap();
            b.into_inner().unwrap().finish().unwrap();
        }
        let out = dir.join("out");
        fs::create_dir_all(&out).unwrap();
        let err = extract_tar_gz(&tgz, &out).unwrap_err();
        assert_eq!(err.code, "unsafe-archive");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn link_targets_must_be_relative_and_contained() {
        assert!(safe_link_target(Path::new("libjvm.so")));
        assert!(safe_link_target(Path::new("./lib/server")));
        assert!(!safe_link_target(Path::new("/etc/passwd")));
        assert!(!safe_link_target(Path::new("../../x")));
    }
}
