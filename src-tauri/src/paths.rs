//! Filesystem layout. Everything lives under the Tauri app directories.
//!   data/versions/<key>/Mindustry.jar + meta.json
//!   data/profiles/<id>/data   (game data: saves, maps, mods, settings)
//!   data/profiles/<id>/work   (working directory for the game process)
//!   config/profiles.json
//!   cache/releases-<channel>.json

use crate::error::CmdError;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

#[derive(Clone, Debug)]
pub struct Roots {
    pub data: PathBuf,
    pub config: PathBuf,
    pub cache: PathBuf,
}

pub fn roots(app: &AppHandle) -> Result<Roots, CmdError> {
    let r = app.path();
    let map = |res: tauri::Result<PathBuf>| res.map_err(|e| CmdError::new("paths", e.to_string()));
    Ok(Roots {
        data: map(r.app_data_dir())?,
        config: map(r.app_config_dir())?,
        cache: map(r.app_cache_dir())?,
    })
}

pub fn version_dir(data: &Path, key: &str) -> PathBuf {
    data.join("versions").join(key)
}

pub fn profile_data_dir(data: &Path, id: &str) -> PathBuf {
    data.join("profiles").join(id).join("data")
}

pub fn profile_work_dir(data: &Path, id: &str) -> PathBuf {
    data.join("profiles").join(id).join("work")
}

/// Keys look like "stable-v160.8" or "be-28069". Only [a-z0-9.-] and no "..", so they are safe as directory names.
pub fn valid_version_key(key: &str) -> bool {
    key.len() <= 64
        && key.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-' || c == '.')
        && !key.contains("..")
        && (key.starts_with("stable-") || key.starts_with("be-"))
}

pub fn valid_profile_id(id: &str) -> bool {
    (8..=64).contains(&id.len())
        && !id.starts_with('-')
        && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_keys_are_path_safe() {
        assert!(valid_version_key("stable-v160.8"));
        assert!(valid_version_key("be-28069"));
        assert!(!valid_version_key("stable-../../x"));
        assert!(!valid_version_key("stable-v1/2"));
        assert!(!valid_version_key("v160.8"));
        assert!(!valid_version_key("stable-V160"));
    }

    #[test]
    fn profile_ids_are_slugs() {
        assert!(valid_profile_id("p18c2f4a1b2c3d4e5"));
        assert!(!valid_profile_id("../etc"));
        assert!(!valid_profile_id("short"));
        assert!(!valid_profile_id("UPPERCASE-ID"));
    }
}
