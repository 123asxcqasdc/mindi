//! Downloads a game JAR to a temporary file, checks size and SHA-256, then moves it into place.
//! A partial or failed download never leaves a file at the final path.

use crate::error::{io_error, CmdError};
use crate::releases::{http_status_error, is_trusted_url, network_error};
use futures_util::StreamExt;
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

pub struct DownloadSpec {
    pub url: String,
    /// Expected size in bytes; 0 means unknown.
    pub size: u64,
    /// Expected lowercase hex SHA-256 from the GitHub release metadata.
    pub sha256: String,
    pub dest_dir: PathBuf,
    pub file_name: String,
}

pub type Progress<'a> = &'a (dyn Fn(u64, Option<u64>) + Send + Sync);

pub async fn download_verified(
    client: &reqwest::Client,
    spec: &DownloadSpec,
    cancel: &AtomicBool,
    progress: Progress<'_>,
) -> Result<PathBuf, CmdError> {
    let mut attempt = 1;
    loop {
        match attempt_once(client, spec, cancel, progress).await {
            Ok(path) => return Ok(path),
            Err(e) if e.code == "network" && attempt < 3 && !cancel.load(Ordering::SeqCst) => {
                attempt += 1;
                std::thread::sleep(Duration::from_secs(2 * attempt as u64));
            }
            Err(e) => return Err(e),
        }
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

async fn attempt_once(
    client: &reqwest::Client,
    spec: &DownloadSpec,
    cancel: &AtomicBool,
    progress: Progress<'_>,
) -> Result<PathBuf, CmdError> {
    let url = reqwest::Url::parse(&spec.url)
        .map_err(|_| CmdError::new("untrusted-url", "invalid download URL"))?;
    if !is_trusted_url(&url) {
        return Err(CmdError::new("untrusted-url", "download URL is not a trusted GitHub HTTPS address"));
    }
    fs::create_dir_all(&spec.dest_dir).map_err(io_error)?;
    let part = spec.dest_dir.join(format!("{}.part", spec.file_name));
    let final_path = spec.dest_dir.join(&spec.file_name);
    let _ = fs::remove_file(&part);

    let resp = client.get(url).send().await.map_err(network_error)?;
    if !resp.status().is_success() {
        return Err(http_status_error(resp.status(), resp.headers()));
    }
    let total = resp.content_length();
    let mut file = File::create(&part).map_err(io_error)?;
    let mut hasher = Sha256::new();
    let mut received: u64 = 0;
    let mut stream = Box::pin(resp.bytes_stream());

    let streamed: Result<(), CmdError> = loop {
        if cancel.load(Ordering::SeqCst) {
            break Err(CmdError::new("cancelled", "download cancelled"));
        }
        match stream.next().await {
            None => break Ok(()),
            Some(Err(e)) => break Err(network_error(e)),
            Some(Ok(chunk)) => {
                if let Err(e) = file.write_all(&chunk) {
                    break Err(io_error(e));
                }
                hasher.update(&chunk);
                received += chunk.len() as u64;
                progress(received, total);
            }
        }
    };
    if let Err(e) = streamed {
        drop(file);
        let _ = fs::remove_file(&part);
        return Err(e);
    }
    if let Err(e) = file.sync_all() {
        drop(file);
        let _ = fs::remove_file(&part);
        return Err(io_error(e));
    }
    drop(file);

    if spec.size > 0 && received != spec.size {
        let _ = fs::remove_file(&part);
        return Err(CmdError::new(
            "size-mismatch",
            format!("downloaded {received} bytes, expected {}", spec.size),
        ));
    }
    let digest = hex(&hasher.finalize());
    if digest != spec.sha256 {
        let _ = fs::remove_file(&part);
        return Err(CmdError::new(
            "checksum-mismatch",
            "downloaded file does not match the published SHA-256; it was discarded",
        ));
    }
    let _ = fs::remove_file(&final_path);
    fs::rename(&part, &final_path).map_err(io_error)?;
    Ok(final_path)
}
