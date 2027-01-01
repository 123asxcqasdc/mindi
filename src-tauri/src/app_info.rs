use serde::Serialize;
use std::path::Path;

/// Installation format, used to decide which update policy applies.
/// The matching rules are heuristics and are documented in docs/update-matrix.md.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub os: String,
    pub arch: String,
    pub install_format: &'static str,
}

pub const PRODUCT_NAME: &str = "MiNdi";

/// Pure rule set so it can be unit-tested without a real installation.
/// `exe` is the path of the running binary, if known.
pub fn install_format(os: &str, appimage: bool, exe: Option<&Path>) -> &'static str {
    if appimage {
        return "appimage";
    }
    if os == "windows" {
        return "windows";
    }
    let exe_text = exe.and_then(|p| p.to_str()).unwrap_or("");
    if exe_text.contains("/target/debug/") || exe_text.contains("/target/release/") {
        return "dev";
    }
    if exe_text.starts_with("/usr/bin/") || exe_text.starts_with("/usr/lib/") {
        // Assumes a system package (.deb installs to /usr/bin). Not proven for every distro.
        return "deb";
    }
    "unknown"
}

pub fn collect(version: &str, exe: Option<&Path>, appimage: bool) -> AppInfo {
    let os = std::env::consts::OS;
    AppInfo {
        name: PRODUCT_NAME.to_string(),
        version: version.to_string(),
        os: os.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        install_format: install_format(os, appimage, exe),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn appimage_wins_over_path() {
        let p = PathBuf::from("/tmp/.mount_x/usr/bin/mindi");
        assert_eq!(install_format("linux", true, Some(&p)), "appimage");
    }

    #[test]
    fn detects_system_and_dev_builds() {
        assert_eq!(install_format("linux", false, Some(Path::new("/usr/bin/mindi"))), "deb");
        assert_eq!(
            install_format("linux", false, Some(Path::new("/home/u/mindi/src-tauri/target/debug/mindi"))),
            "dev"
        );
        assert_eq!(install_format("linux", false, Some(Path::new("/opt/mindi/mindi"))), "unknown");
        assert_eq!(install_format("linux", false, None), "unknown");
    }

    #[test]
    fn windows_is_reported_as_windows() {
        assert_eq!(install_format("windows", false, Some(Path::new("C:\\Program Files\\MiNdi\\mindi.exe"))), "windows");
    }
}
