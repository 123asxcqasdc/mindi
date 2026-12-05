//! Installed game versions on disk. Each version has Mindustry.jar and a meta.json written after verification.

use crate::error::{io_error, CmdError};
use crate::paths::valid_version_key;
use crate::releases::ReleaseEntry;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstalledVersion {
    pub key: String,
    pub channel: String,
    pub tag: String,
    pub label: String,
    pub sha256: String,
    pub size: u64,
    pub installed_at: u64,
}

pub const JAR_NAME: &str = "Mindustry.jar";

pub fn list_installed(data: &Path) -> Vec<InstalledVersion> {
    let Ok(rd) = fs::read_dir(data.join("versions")) else {
        return vec![];
    };
    let mut out = Vec::new();
    for entry in rd.flatten() {
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        if !valid_version_key(&name) {
            continue;
        }
        let dir = entry.path();
        if !dir.join(JAR_NAME).is_file() {
            continue;
        }
        let Ok(text) = fs::read_to_string(dir.join("meta.json")) else {
            continue;
        };
        let Ok(meta) = serde_json::from_str::<InstalledVersion>(&text) else {
            continue;
        };
        if meta.key == name {
            out.push(meta);
        }
    }
    out.sort_by(|a, b| a.key.cmp(&b.key));
    out
}

pub fn write_meta(dir: &Path, meta: &InstalledVersion) -> Result<(), CmdError> {
    let text = serde_json::to_string_pretty(meta)
        .map_err(|e| CmdError::new("internal", format!("cannot encode metadata: {e}")))?;
    let tmp = dir.join("meta.json.tmp");
    fs::write(&tmp, text).map_err(io_error)?;
    fs::rename(&tmp, dir.join("meta.json")).map_err(io_error)
}

pub fn meta_from_release(entry: &ReleaseEntry, sha256: String, now: u64) -> InstalledVersion {
    InstalledVersion {
        key: entry.key.clone(),
        channel: entry.channel.clone(),
        tag: entry.tag.clone(),
        label: entry.label.clone(),
        sha256,
        size: entry.size,
        installed_at: now,
    }
}
