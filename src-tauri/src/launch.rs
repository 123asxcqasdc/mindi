//! Builds the Java command line and runs the game as a child process. Arguments are passed as an argv array.

use crate::error::CmdError;
use crate::java::{self, Candidate, JavaProbe};
use crate::profiles::Profile;
use crate::state::{lock, push_log};
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::ffi::OsString;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LaunchStarted {
    pub pid: u32,
}

/// Minimum Java major version. Only the v160.x line is verified against upstream source (build.gradle target 17).
/// Other versions return None and the launcher does not claim a requirement.
pub fn required_java(version_key: &str) -> Option<u32> {
    let tag = version_key.strip_prefix("stable-")?.strip_prefix('v')?;
    let major: u32 = tag.split('.').next()?.parse().ok()?;
    if major >= 160 {
        Some(17)
    } else {
        None
    }
}

/// Mindustry reads its data directory from -Dmindustry.data.dir (see ClientLauncher.setup() upstream).
pub fn build_args(profile: &Profile, data_dir: &Path, jar: &Path) -> Vec<OsString> {
    let mut args: Vec<OsString> = vec![OsString::from(format!("-Xmx{}m", profile.memory_mb))];
    args.extend(profile.extra_jvm_args.iter().map(OsString::from));
    let mut prop = OsString::from("-Dmindustry.data.dir=");
    prop.push(data_dir.as_os_str());
    args.push(prop);
    args.push(OsString::from("-jar"));
    args.push(jar.as_os_str().to_owned());
    args
}

fn quote(s: &str) -> String {
    if s.chars().any(|c| c.is_whitespace() || c == '"') {
        format!("\"{}\"", s.replace('"', "\\\""))
    } else {
        s.to_string()
    }
}

/// Human-readable command for the log. Display only, never executed. Secret-looking values are hidden.
pub fn display_command(program: &Path, args: &[OsString]) -> String {
    let mut parts = vec![quote(&program.to_string_lossy())];
    for a in args {
        let s = a.to_string_lossy().into_owned();
        let lower = s.to_lowercase();
        let shown = if ["token=", "password=", "secret="].iter().any(|k| lower.contains(k)) {
            let key = s.split('=').next().unwrap_or("").to_string();
            format!("{key}=<redacted>")
        } else {
            s
        };
        parts.push(quote(&shown));
    }
    parts.join(" ")
}

/// Picks a Java for this profile: the chosen executable, or the first detected one that meets the requirement.
pub fn resolve_java(profile: &Profile, version_key: &str, managed: Option<PathBuf>) -> Result<PathBuf, CmdError> {
    let required = required_java(version_key);
    let candidates: Vec<Candidate> = match &profile.java_path {
        Some(p) => {
            let path = PathBuf::from(p);
            if !path.is_file() {
                return Err(CmdError::new("java-missing", "the Java executable chosen in the profile does not exist"));
            }
            vec![Candidate { path, source: "PROFILE" }]
        }
        None => {
            // The Java installed by MiNdi comes first, then whatever the system provides.
            let mut list: Vec<Candidate> = Vec::new();
            if let Some(path) = managed.filter(|p| p.is_file()) {
                list.push(Candidate { path, source: "MANAGED" });
            }
            list.extend(
                java::candidates(std::env::var_os("JAVA_HOME"), std::env::var_os("PATH"))
                    .into_iter()
                    .filter(|c| c.path.is_file()),
            );
            list
        }
    };
    if candidates.is_empty() {
        return Err(CmdError::new("java-missing", "Java was not found"));
    }
    let mut last: Option<CmdError> = None;
    for c in &candidates {
        let probe: JavaProbe = java::probe(c);
        match (probe.major, required) {
            (Some(m), Some(min)) if m < min => {
                last = Some(CmdError::new(
                    "java-too-old",
                    format!("Java {m} is too old; Java {min} or newer is required for this version"),
                ));
            }
            (Some(_), _) => return Ok(PathBuf::from(&probe.path)),
            (None, _) => {
                let why = probe.error.clone().unwrap_or_default();
                last = Some(CmdError::new("java-invalid", format!("cannot use {}: {why}", probe.path)));
            }
        }
    }
    Err(last.unwrap_or_else(|| CmdError::new("java-missing", "Java was not found")))
}

pub type RunMap = Arc<Mutex<HashMap<String, u32>>>;
pub type LogBuf = Arc<Mutex<VecDeque<String>>>;

fn spawn_reader<R: Read + Send + 'static>(stream: R, label: &'static str, logs: LogBuf) {
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stream);
        let mut buf = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    let text = String::from_utf8_lossy(&buf);
                    let line = text.trim_end_matches(&['\r', '\n'][..]).to_string();
                    push_log(&logs, format!("[{label}] {line}"));
                }
            }
        }
    });
}

/// Waits for the process to exit and removes it from the running set.
pub fn spawn_watcher(mut child: Child, profile_id: String, running: RunMap, logs: LogBuf) {
    std::thread::spawn(move || {
        let code = child.wait().ok().and_then(|s| s.code());
        if let Ok(mut map) = running.lock() {
            map.remove(&profile_id);
        }
        let shown = code.map(|c| c.to_string()).unwrap_or_else(|| "unknown".to_string());
        push_log(&logs, format!("[launcher] game process exited with code {shown}"));
    });
}

/// Starts the game for a profile. Fails if the profile is already running.
pub fn start(
    profile: &Profile,
    java: &Path,
    jar: &Path,
    data_dir: &Path,
    work_dir: &Path,
    running: &RunMap,
    logs: &LogBuf,
) -> Result<LaunchStarted, CmdError> {
    {
        let mut map = lock(running)?;
        if map.contains_key(&profile.id) {
            return Err(CmdError::new("profile-busy", "this profile is already running"));
        }
        map.insert(profile.id.clone(), 0);
    }
    let args = build_args(profile, data_dir, jar);
    let spawned = java::no_window(Command::new(java).args(&args))
        .current_dir(work_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn();
    let mut child = match spawned {
        Ok(c) => c,
        Err(e) => {
            if let Ok(mut map) = running.lock() {
                map.remove(&profile.id);
            }
            return Err(CmdError::new("launch-failed", format!("cannot start Java: {e}")));
        }
    };
    let pid = child.id();
    lock(running)?.insert(profile.id.clone(), pid);
    push_log(
        logs,
        format!("[launcher] started \"{}\" (pid {pid}): {}", profile.name, display_command(java, &args)),
    );
    if let Some(out) = child.stdout.take() {
        spawn_reader(out, "game", logs.clone());
    }
    if let Some(err) = child.stderr.take() {
        spawn_reader(err, "game-err", logs.clone());
    }
    spawn_watcher(child, profile.id.clone(), running.clone(), logs.clone());
    Ok(LaunchStarted { pid })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn java_requirement_is_only_claimed_where_verified() {
        assert_eq!(required_java("stable-v160.8"), Some(17));
        assert_eq!(required_java("stable-v126.2"), None);
        assert_eq!(required_java("be-28069"), None);
    }

    #[test]
    fn data_dir_is_one_argument_even_with_spaces_and_cyrillic() {
        let p = Profile {
            id: "abcd1234".into(),
            name: "A".into(),
            version_key: None,
            java_path: None,
            memory_mb: 1024,
            extra_jvm_args: vec!["-XX:+UseSerialGC".into()],
        };
        let args = build_args(&p, Path::new("/home/u/Игры/My Data/data"), Path::new("/x/Mindustry.jar"));
        assert_eq!(args[0], OsString::from("-Xmx1024m"));
        assert_eq!(args[2], OsString::from("-Dmindustry.data.dir=/home/u/Игры/My Data/data"));
        assert_eq!(args.len(), 5);
    }

    #[test]
    fn display_hides_secret_values() {
        let shown = display_command(
            Path::new("/usr/bin/java"),
            &[OsString::from("-Dtoken=abc"), OsString::from("-jar")],
        );
        assert!(shown.contains("-Dtoken=<redacted>") || shown.contains("<redacted>"));
        assert!(!shown.contains("abc"));
    }
}
