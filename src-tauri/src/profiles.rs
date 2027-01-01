//! Profile model, validation and the on-disk store (config/profiles.json, schema version 1).
//! Validation mirrors src/core/profiles.ts; both sides must agree.

use crate::error::{invalid, io_error, CmdError};
use crate::paths::{profile_data_dir, profile_work_dir, valid_profile_id, valid_version_key, Roots};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const SCHEMA_VERSION: u32 = 1;
pub const DEFAULT_MEMORY_MB: u32 = 1536;
pub const MIN_MEMORY_MB: u32 = 512;
pub const MAX_MEMORY_MB: u32 = 16384;
pub const MAX_NAME_CHARS: usize = 64;
/// Arguments the launcher manages itself. Users must use the dedicated profile fields.
const FORBIDDEN_JVM: [&str; 4] = ["-Xmx", "-Xms", "-Dmindustry.data.dir", "-DMINDUSTRY_DATA_DIR"];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: String,
    pub name: String,
    pub version_key: Option<String>,
    pub java_path: Option<String>,
    pub memory_mb: u32,
    pub extra_jvm_args: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Store {
    pub schema_version: u32,
    pub active_profile_id: Option<String>,
    pub profiles: Vec<Profile>,
}

pub fn normalize_name(raw: &str) -> Result<String, CmdError> {
    let name = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() || name.chars().count() > MAX_NAME_CHARS {
        return Err(invalid("profile name must be 1–64 characters"));
    }
    if name.chars().any(|c| c.is_control()) {
        return Err(invalid("profile name contains control characters"));
    }
    Ok(name)
}

/// Validates a profile against the other profiles and returns the normalised copy.
pub fn validate(p: &Profile, others: &[Profile]) -> Result<Profile, CmdError> {
    if !valid_profile_id(&p.id) {
        return Err(invalid("invalid profile id"));
    }
    let name = normalize_name(&p.name)?;
    let lower = name.to_lowercase();
    if others.iter().any(|o| o.id != p.id && o.name.to_lowercase() == lower) {
        return Err(invalid("a profile with this name already exists"));
    }
    if !(MIN_MEMORY_MB..=MAX_MEMORY_MB).contains(&p.memory_mb) {
        return Err(invalid(format!("memory must be {MIN_MEMORY_MB}–{MAX_MEMORY_MB} MB")));
    }
    let mut args = Vec::new();
    for raw in &p.extra_jvm_args {
        let a = raw.trim().to_string();
        if a.is_empty() || a.len() > 256 || !a.starts_with('-') {
            return Err(invalid(format!("JVM argument must start with '-': {raw:?}")));
        }
        if a.chars().any(|c| c.is_control()) {
            return Err(invalid("JVM argument contains control characters"));
        }
        if FORBIDDEN_JVM.iter().any(|f| a.starts_with(*f)) {
            return Err(invalid(format!("'{a}' is managed by the launcher; use the profile settings instead")));
        }
        args.push(a);
    }
    if let Some(jp) = &p.java_path {
        if !Path::new(jp).is_absolute() {
            return Err(invalid("the Java path must be absolute"));
        }
    }
    if let Some(key) = &p.version_key {
        if !valid_version_key(key) {
            return Err(invalid("invalid game version key"));
        }
    }
    Ok(Profile {
        id: p.id.clone(),
        name,
        version_key: p.version_key.clone(),
        java_path: p.java_path.clone(),
        memory_mb: p.memory_mb,
        extra_jvm_args: args,
    })
}

pub fn new_profile_id() -> String {
    let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    format!("p{nanos:x}")
}

pub fn ensure_profile_dirs(data: &Path, id: &str) -> Result<(), CmdError> {
    fs::create_dir_all(profile_data_dir(data, id)).map_err(io_error)?;
    fs::create_dir_all(profile_work_dir(data, id)).map_err(io_error)?;
    Ok(())
}

fn store_path(config: &Path) -> PathBuf {
    config.join("profiles.json")
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

fn default_store(roots: &Roots) -> Result<Store, CmdError> {
    let id = new_profile_id();
    ensure_profile_dirs(&roots.data, &id)?;
    Ok(Store {
        schema_version: SCHEMA_VERSION,
        active_profile_id: Some(id.clone()),
        profiles: vec![Profile {
            id,
            name: "Default".to_string(),
            version_key: None,
            java_path: None,
            memory_mb: DEFAULT_MEMORY_MB,
            extra_jvm_args: vec![],
        }],
    })
}

fn parse_store(text: &str) -> Result<Store, CmdError> {
    let s: Store = serde_json::from_str(text)
        .map_err(|e| CmdError::new("invalid-config", format!("profiles.json is not valid: {e}")))?;
    if s.schema_version != SCHEMA_VERSION {
        return Err(CmdError::new("invalid-config", "profiles.json has an unsupported schema version"));
    }
    let mut seen = HashSet::new();
    let mut clean: Vec<Profile> = Vec::new();
    for p in &s.profiles {
        if !seen.insert(p.id.clone()) {
            return Err(CmdError::new("invalid-config", "duplicate profile id"));
        }
        let v = validate(p, &clean).map_err(|e| CmdError::new("invalid-config", e.message))?;
        clean.push(v);
    }
    if clean.is_empty() {
        return Err(CmdError::new("invalid-config", "no profiles in profiles.json"));
    }
    let active = s
        .active_profile_id
        .filter(|id| clean.iter().any(|p| &p.id == id))
        .or_else(|| clean.first().map(|p| p.id.clone()));
    Ok(Store { schema_version: SCHEMA_VERSION, active_profile_id: active, profiles: clean })
}

/// Loads the store. A damaged file is renamed to profiles.json.bad-<time> and a default profile is created.
pub fn load(roots: &Roots) -> Result<Store, CmdError> {
    fs::create_dir_all(&roots.config).map_err(io_error)?;
    let path = store_path(&roots.config);
    match fs::read_to_string(&path) {
        Ok(text) => match parse_store(&text) {
            Ok(store) => Ok(store),
            Err(_) => {
                let bad = roots.config.join(format!("profiles.json.bad-{}", now_secs()));
                let _ = fs::rename(&path, &bad);
                let store = default_store(roots)?;
                save(roots, &store)?;
                Ok(store)
            }
        },
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let store = default_store(roots)?;
            save(roots, &store)?;
            Ok(store)
        }
        Err(e) => Err(io_error(e)),
    }
}

pub fn save(roots: &Roots, store: &Store) -> Result<(), CmdError> {
    fs::create_dir_all(&roots.config).map_err(io_error)?;
    let path = store_path(&roots.config);
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(store)
        .map_err(|e| CmdError::new("internal", format!("cannot encode profiles: {e}")))?;
    fs::write(&tmp, text).map_err(io_error)?;
    fs::rename(&tmp, &path).map_err(io_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn profile(id: &str, name: &str) -> Profile {
        Profile {
            id: id.into(),
            name: name.into(),
            version_key: None,
            java_path: None,
            memory_mb: DEFAULT_MEMORY_MB,
            extra_jvm_args: vec![],
        }
    }

    #[test]
    fn names_are_trimmed_and_checked() {
        assert_eq!(normalize_name("  My   Profile ").unwrap(), "My Profile");
        assert!(normalize_name("   ").is_err());
        assert!(normalize_name("bad\u{7}name").is_err());
    }

    #[test]
    fn names_are_unique_case_insensitively() {
        let others = vec![profile("abcd1234", "Main")];
        let p = profile("zzzz9999", "  main ");
        assert!(validate(&p, &others).is_err());
    }

    #[test]
    fn jvm_args_cannot_override_managed_settings() {
        let mut p = profile("abcd1234", "A");
        p.extra_jvm_args = vec!["-XX:+UseSerialGC".into()];
        assert!(validate(&p, &[]).is_ok());
        for bad in ["-Xmx4g", "-Dmindustry.data.dir=/tmp/x", "plain", "-X\nx"] {
            p.extra_jvm_args = vec![bad.into()];
            assert!(validate(&p, &[]).is_err(), "{bad} should be rejected");
        }
    }

    #[test]
    fn memory_and_java_path_are_checked() {
        let mut p = profile("abcd1234", "A");
        p.memory_mb = 100;
        assert!(validate(&p, &[]).is_err());
        p.memory_mb = 2048;
        p.java_path = Some("java".into());
        assert!(validate(&p, &[]).is_err());
        p.java_path = Some("/usr/bin/java".into());
        assert!(validate(&p, &[]).is_ok());
    }

    #[test]
    fn corrupt_store_is_rejected_by_parser() {
        assert!(parse_store("{not json").is_err());
        assert!(parse_store(r#"{"schemaVersion":9,"activeProfileId":null,"profiles":[]}"#).is_err());
    }
}
