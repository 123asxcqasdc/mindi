use serde::Serialize;

/// Error sent to the UI. `code` is stable and mapped to a localized message; `message` is for diagnostics.
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CmdError {
    pub code: String,
    pub message: String,
}

impl CmdError {
    pub fn new(code: &str, message: impl Into<String>) -> Self {
        CmdError { code: code.to_string(), message: message.into() }
    }
}

pub fn invalid(message: impl Into<String>) -> CmdError {
    CmdError::new("invalid-input", message)
}

pub fn io_error(e: std::io::Error) -> CmdError {
    CmdError::new("io", format!("file system error: {e}"))
}
