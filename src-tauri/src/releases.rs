//! GitHub release source adapters. Tags and asset names are matched by pattern, never hard-coded.
//! Only HTTPS requests to GitHub hosts are allowed, including redirects.

use crate::error::CmdError;
use crate::paths::valid_version_key;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::Duration;

pub const USER_AGENT: &str = "MiNdi/0.1 (+https://github.com/123asxcqasdc/mindi)";
const TRUSTED_HOSTS: [&str; 3] = [
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Channel {
    Stable,
    BleedingEdge,
}

impl Channel {
    pub fn parse(s: &str) -> Option<Channel> {
        match s {
            "stable" => Some(Channel::Stable),
            "bleeding-edge" => Some(Channel::BleedingEdge),
            _ => None,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Channel::Stable => "stable",
            Channel::BleedingEdge => "bleeding-edge",
        }
    }

    pub fn slug(self) -> &'static str {
        match self {
            Channel::Stable => "stable",
            Channel::BleedingEdge => "be",
        }
    }

    pub fn repo(self) -> &'static str {
        match self {
            Channel::Stable => "Anuken/Mindustry",
            Channel::BleedingEdge => "Anuken/MindustryBuilds",
        }
    }

    /// Returns the display label if this tag is acceptable for the channel.
    pub fn label_for_tag(self, tag: &str) -> Option<String> {
        match self {
            Channel::Stable => {
                let rest = tag.strip_prefix('v')?;
                let ok = rest.starts_with(|c: char| c.is_ascii_digit())
                    && rest.chars().all(|c| c.is_ascii_digit() || c == '.')
                    && !rest.contains("..")
                    && !rest.ends_with('.');
                if ok {
                    Some(rest.to_string())
                } else {
                    None
                }
            }
            Channel::BleedingEdge => {
                if !tag.is_empty() && tag.chars().all(|c| c.is_ascii_digit()) {
                    Some(format!("build {tag}"))
                } else {
                    None
                }
            }
        }
    }

    /// Stable publishes "Mindustry.jar". Bleeding Edge publishes "Mindustry-BE-Desktop-<build>.jar".
    pub fn is_game_jar(self, tag: &str, name: &str) -> bool {
        match self {
            Channel::Stable => name == "Mindustry.jar",
            Channel::BleedingEdge => name
                .strip_prefix("Mindustry-BE-Desktop-")
                .and_then(|s| s.strip_suffix(".jar"))
                .map(|mid| mid == tag && !mid.is_empty())
                .unwrap_or(false),
        }
    }
}

pub fn key_for(channel: Channel, tag: &str) -> String {
    format!("{}-{}", channel.slug(), tag)
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseEntry {
    pub key: String,
    pub channel: String,
    pub tag: String,
    pub label: String,
    pub published_at: String,
    pub prerelease: bool,
    pub jar_name: String,
    pub jar_url: String,
    pub size: u64,
    pub sha256: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseList {
    pub items: Vec<ReleaseEntry>,
    pub from_cache: bool,
    pub error: Option<CmdError>,
}

#[derive(Deserialize)]
struct RawRelease {
    tag_name: String,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    assets: Vec<RawAsset>,
}

#[derive(Deserialize)]
struct RawAsset {
    name: String,
    #[serde(default)]
    size: u64,
    browser_download_url: String,
    #[serde(default)]
    digest: Option<String>,
}

pub fn is_trusted_url(url: &reqwest::Url) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none()
        && url.host_str().map(|h| TRUSTED_HOSTS.contains(&h)).unwrap_or(false)
}

/// Accepts only "sha256:<64 hex>" and returns lowercase hex.
pub fn parse_digest(raw: &str) -> Option<String> {
    let hex = raw.strip_prefix("sha256:")?;
    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(hex.to_ascii_lowercase())
    } else {
        None
    }
}

/// Parses GitHub's release list. Releases without exactly one matching game JAR are skipped.
pub fn parse_releases(bytes: &[u8], channel: Channel) -> Result<Vec<ReleaseEntry>, CmdError> {
    let raw: Vec<RawRelease> = serde_json::from_slice(bytes)
        .map_err(|e| CmdError::new("invalid-release", format!("cannot parse releases: {e}")))?;
    let mut out = Vec::new();
    for r in raw {
        if r.draft {
            continue;
        }
        let Some(label) = channel.label_for_tag(&r.tag_name) else {
            continue;
        };
        let jars: Vec<&RawAsset> = r
            .assets
            .iter()
            .filter(|a| channel.is_game_jar(&r.tag_name, &a.name))
            .collect();
        if jars.len() != 1 {
            continue;
        }
        let asset = jars[0];
        let trusted = reqwest::Url::parse(&asset.browser_download_url)
            .map(|u| is_trusted_url(&u))
            .unwrap_or(false);
        if !trusted {
            continue;
        }
        let key = key_for(channel, &r.tag_name);
        if !valid_version_key(&key) {
            continue;
        }
        out.push(ReleaseEntry {
            key,
            channel: channel.name().to_string(),
            tag: r.tag_name.clone(),
            label,
            published_at: r.published_at.unwrap_or_default(),
            prerelease: r.prerelease,
            jar_name: asset.name.clone(),
            jar_url: asset.browser_download_url.clone(),
            size: asset.size,
            sha256: asset.digest.as_deref().and_then(parse_digest),
        });
    }
    Ok(out)
}

pub fn http_client() -> Result<reqwest::Client, CmdError> {
    reqwest::Client::builder()
        .user_agent(USER_AGENT)
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= 5 {
                attempt.error("too many redirects")
            } else if is_trusted_url(attempt.url()) {
                attempt.follow()
            } else {
                attempt.error("redirect to an untrusted host")
            }
        }))
        .build()
        .map_err(|e| CmdError::new("network", format!("cannot create HTTP client: {e}")))
}

pub fn network_error(e: reqwest::Error) -> CmdError {
    CmdError::new("network", format!("network error: {e}"))
}

pub fn http_status_error(status: reqwest::StatusCode, headers: &reqwest::header::HeaderMap) -> CmdError {
    let remaining_zero =
        headers.get("x-ratelimit-remaining").and_then(|v| v.to_str().ok()) == Some("0");
    if status.as_u16() == 429 || (status.as_u16() == 403 && remaining_zero) {
        return CmdError::new("github-rate-limit", "GitHub rate limit reached; try again later");
    }
    match status.as_u16() {
        403 => CmdError::new("http-403", "access denied by the server (403)"),
        404 => CmdError::new("http-404", "not found (404)"),
        code => CmdError::new("http-error", format!("HTTP {code}")),
    }
}

pub async fn fetch_releases(channel: Channel) -> Result<Vec<ReleaseEntry>, CmdError> {
    let client = http_client()?;
    let url = format!("https://api.github.com/repos/{}/releases?per_page=20", channel.repo());
    let resp = client
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(network_error)?;
    if !resp.status().is_success() {
        return Err(http_status_error(resp.status(), resp.headers()));
    }
    let bytes = resp.bytes().await.map_err(network_error)?;
    parse_releases(&bytes, channel)
}

pub fn cache_path(cache_root: &Path, channel: Channel) -> PathBuf {
    cache_root.join(format!("releases-{}.json", channel.slug()))
}

pub fn read_cache(path: &Path) -> Option<Vec<ReleaseEntry>> {
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

pub fn write_cache(path: &Path, items: &[ReleaseEntry]) -> Result<(), CmdError> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(crate::error::io_error)?;
    }
    let text = serde_json::to_string_pretty(items)
        .map_err(|e| CmdError::new("internal", format!("cannot encode cache: {e}")))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, text).map_err(crate::error::io_error)?;
    std::fs::rename(&tmp, path).map_err(crate::error::io_error)
}

#[cfg(test)]
mod tests {
    use super::*;

    const STABLE: &str = r#"[{"tag_name":"v160.8","published_at":"2026-11-18T20:23:09Z","prerelease":false,"draft":false,
      "assets":[
        {"name":"assets.jar","size":1,"browser_download_url":"https://github.com/Anuken/Mindustry/releases/download/v160.8/assets.jar"},
        {"name":"Mindustry.jar","size":88583367,"browser_download_url":"https://github.com/Anuken/Mindustry/releases/download/v160.8/Mindustry.jar","digest":"sha256:6dd6da921d5021a84823456e05b477ee8de8511990d40de850b37dd0905152f2"}
      ]}]"#;

    #[test]
    fn parses_stable_and_picks_game_jar() {
        let items = parse_releases(STABLE.as_bytes(), Channel::Stable).unwrap();
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].key, "stable-v160.8");
        assert_eq!(items[0].label, "160.8");
        assert_eq!(items[0].jar_name, "Mindustry.jar");
        assert_eq!(items[0].size, 88583367);
        assert_eq!(items[0].sha256.as_deref(), Some("6dd6da921d5021a84823456e05b477ee8de8511990d40de850b37dd0905152f2"));
    }

    #[test]
    fn skips_untrusted_hosts_and_drafts() {
        let bad = r#"[{"tag_name":"v1.0","draft":false,"assets":[{"name":"Mindustry.jar","size":1,"browser_download_url":"https://evil.example/Mindustry.jar"}]},
                      {"tag_name":"v2.0","draft":true,"assets":[{"name":"Mindustry.jar","size":1,"browser_download_url":"https://github.com/x/Mindustry.jar"}]}]"#;
        assert!(parse_releases(bad.as_bytes(), Channel::Stable).unwrap().is_empty());
    }

    #[test]
    fn bleeding_edge_matches_build_jar() {
        let be = r#"[{"tag_name":"28069","assets":[
            {"name":"Mindustry-BE-Android-28069.apk","size":1,"browser_download_url":"https://github.com/a/b.apk"},
            {"name":"Mindustry-BE-Desktop-28069.jar","size":2,"browser_download_url":"https://github.com/a/Mindustry-BE-Desktop-28069.jar"}]}]"#;
        let items = parse_releases(be.as_bytes(), Channel::BleedingEdge).unwrap();
        assert_eq!(items[0].key, "be-28069");
        assert_eq!(items[0].label, "build 28069");
        assert_eq!(items[0].jar_name, "Mindustry-BE-Desktop-28069.jar");
    }

    #[test]
    fn digest_must_be_sha256_hex() {
        assert!(parse_digest("md5:abc").is_none());
        assert!(parse_digest("sha256:XYZ").is_none());
        assert_eq!(parse_digest(&format!("sha256:{}", "A".repeat(64))), Some("a".repeat(64)));
    }

    #[test]
    fn tag_rules_per_channel() {
        assert_eq!(Channel::Stable.label_for_tag("v160.8"), Some("160.8".into()));
        assert!(Channel::Stable.label_for_tag("160.8").is_none());
        assert!(Channel::Stable.label_for_tag("v160..8").is_none());
        assert!(Channel::BleedingEdge.label_for_tag("v160.8").is_none());
    }
}
