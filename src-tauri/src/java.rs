//! Java discovery. Only candidates named "java" (or "java.exe") are executed, and
//! always with the fixed argument `-version`. No shell is involved.

use serde::Serialize;
use std::ffi::OsString;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// On Windows a console program started from a GUI process opens its own console window.
/// CREATE_NO_WINDOW prevents that. It is a no-op on other systems.
pub fn no_window(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

const PROBE_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_OUTPUT_BYTES: u64 = 64 * 1024;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct JavaProbe {
    pub path: String,
    pub source: &'static str,
    pub major: Option<u32>,
    pub raw_version: Option<String>,
    pub error: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Candidate {
    pub path: PathBuf,
    pub source: &'static str,
}

fn exe_name() -> &'static str {
    if cfg!(windows) {
        "java.exe"
    } else {
        "java"
    }
}

/// Builds candidates from JAVA_HOME and PATH. Relative entries are ignored so that a
/// relative PATH cannot make the launcher execute a binary from the working directory.
pub fn candidates(java_home: Option<OsString>, path_var: Option<OsString>) -> Vec<Candidate> {
    let mut out: Vec<Candidate> = Vec::new();
    if let Some(home) = java_home {
        let home = PathBuf::from(home);
        if home.is_absolute() {
            push_unique(&mut out, home.join("bin").join(exe_name()), "JAVA_HOME");
        }
    }
    if let Some(path_var) = path_var {
        for dir in std::env::split_paths(&path_var) {
            if dir.is_absolute() {
                push_unique(&mut out, dir.join(exe_name()), "PATH");
            }
        }
    }
    out
}

fn push_unique(out: &mut Vec<Candidate>, path: PathBuf, source: &'static str) {
    if !out.iter().any(|c| c.path == path) {
        out.push(Candidate { path, source });
    }
}

/// Parses the first line of `java -version` output (printed to stderr).
/// Returns (major, raw version string). Handles "1.8.0_392" and "17.0.9" styles.
pub fn parse_java_version(text: &str) -> Option<(u32, String)> {
    let start = text.find("version \"")? + "version \"".len();
    let rest = &text[start..];
    let end = rest.find('"')?;
    let raw = &rest[..end];
    if let Some(legacy) = raw.strip_prefix("1.") {
        let digits: String = legacy.chars().take_while(|c| c.is_ascii_digit()).collect();
        return digits.parse::<u32>().ok().map(|m| (m, raw.to_string()));
    }
    let digits: String = raw.chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse::<u32>().ok().map(|m| (m, raw.to_string()))
}

fn fail(candidate: &Candidate, msg: String) -> JavaProbe {
    JavaProbe {
        path: candidate.path.to_string_lossy().into_owned(),
        source: candidate.source,
        major: None,
        raw_version: None,
        error: Some(msg),
    }
}

/// Runs `<candidate> -version` with a timeout and parses the version. Never uses a shell.
pub fn probe(candidate: &Candidate) -> JavaProbe {
    let mut child = match no_window(Command::new(&candidate.path).arg("-version"))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
    {
        Ok(c) => c,
        Err(e) => return fail(candidate, format!("cannot run: {e}")),
    };

    let started = Instant::now();
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if started.elapsed() > PROBE_TIMEOUT {
                    let _ = child.kill();
                    let _ = child.wait();
                    return fail(candidate, "timed out".to_string());
                }
                std::thread::sleep(Duration::from_millis(30));
            }
            Err(e) => return fail(candidate, format!("wait failed: {e}")),
        }
    };

    let mut text = String::new();
    if let Some(err) = child.stderr.take() {
        let _ = err.take(MAX_OUTPUT_BYTES).read_to_string(&mut text);
    }
    if let Some(out) = child.stdout.take() {
        let _ = out.take(MAX_OUTPUT_BYTES).read_to_string(&mut text);
    }
    match parse_java_version(&text) {
        Some((major, raw)) => JavaProbe {
            path: candidate.path.to_string_lossy().into_owned(),
            source: candidate.source,
            major: Some(major),
            raw_version: Some(raw),
            error: None,
        },
        None => fail(candidate, format!("no version in output (exit {})", status.code().unwrap_or(-1))),
    }
}

/// Probes every candidate that exists as a file. Missing paths are skipped silently.
pub fn detect(candidates: &[Candidate]) -> Vec<JavaProbe> {
    candidates
        .iter()
        .filter(|c| Path::is_file(&c.path))
        .map(probe)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_modern_and_legacy_versions() {
        assert_eq!(parse_java_version("openjdk version \"17.0.9\" 2023-10-17"), Some((17, "17.0.9".into())));
        assert_eq!(parse_java_version("java version \"1.8.0_392\""), Some((8, "1.8.0_392".into())));
        assert_eq!(parse_java_version("openjdk version \"21.0.2-ea\""), Some((21, "21.0.2-ea".into())));
    }

    #[test]
    fn rejects_unreadable_output() {
        assert_eq!(parse_java_version("command not found"), None);
        assert_eq!(parse_java_version("version \"\""), None);
    }

    #[test]
    fn ignores_relative_path_entries_and_dedupes() {
        let path = std::env::join_paths(["relative/dir", "/usr/bin", "/usr/bin"]).unwrap();
        let c = candidates(None, Some(path));
        assert_eq!(c.len(), 1);
        assert_eq!(c[0].source, "PATH");
        assert!(c[0].path.is_absolute());
    }

    #[test]
    fn uses_java_home_first_when_absolute() {
        let c = candidates(Some(OsString::from("/opt/jdk-17")), Some(OsString::from("/usr/bin")));
        assert_eq!(c[0].source, "JAVA_HOME");
        assert!(c[0].path.starts_with("/opt/jdk-17"));
        let relative = candidates(Some(OsString::from("jdk")), None);
        assert!(relative.is_empty());
    }

    #[test]
    fn missing_candidates_are_skipped() {
        let c = vec![Candidate { path: PathBuf::from("/definitely/not/here/java"), source: "PATH" }];
        assert!(detect(&c).is_empty());
    }
}
