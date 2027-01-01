use crate::error::CmdError;
use std::collections::{HashMap, VecDeque};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, MutexGuard};

pub const LOG_CAP: usize = 2000;
const LINE_CAP: usize = 4000;

/// Shared runtime state. Every field is behind an Arc so it can be cloned into background threads.
#[derive(Clone, Default)]
pub struct AppState {
    /// Serialises read-modify-write of profiles.json.
    pub store_lock: Arc<Mutex<()>>,
    /// profile id -> pid of the running game process.
    pub running: Arc<Mutex<HashMap<String, u32>>>,
    /// Ring buffer of the most recent game and launcher log lines.
    pub logs: Arc<Mutex<VecDeque<String>>>,
    /// Cancel flag of the active download, if any.
    pub download: Arc<Mutex<Option<Arc<AtomicBool>>>>,
}

pub fn lock<T>(m: &Mutex<T>) -> Result<MutexGuard<'_, T>, CmdError> {
    m.lock().map_err(|_| CmdError::new("internal", "internal state is unavailable"))
}

pub fn push_log(logs: &Mutex<VecDeque<String>>, line: impl Into<String>) {
    let mut line: String = line.into();
    if line.chars().count() > LINE_CAP {
        line = line.chars().take(LINE_CAP).collect::<String>() + "…";
    }
    if let Ok(mut buf) = logs.lock() {
        if buf.len() >= LOG_CAP {
            buf.pop_front();
        }
        buf.push_back(line);
    }
}
