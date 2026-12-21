use reqwest::Client;
use std::fs;
use std::time::{SystemTime, UNIX_EPOCH};

pub const BROWSER_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
pub const APP_USER_AGENT: &str = "MusicApp/0.1.0 (https://github.com/simonerancati/MusicApp)";
pub const ACCEPT_LANGUAGE: &str = "en-US,en;q=0.9,it;q=0.8";
pub const JSON_ACCEPT: &str = "application/json, text/plain, */*";
pub const HTML_ACCEPT: &str =
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8";

/// Description of an HTTP resource to download.
#[derive(Debug, Clone)]
pub struct ResourceRequest {
    pub url: String,
    pub site_label: String,
    pub user_agent: String,
    pub accept: String,
    pub referer: Option<String>,
    pub extra_headers: Vec<(String, String)>,
}

impl ResourceRequest {
    pub fn new(url: impl Into<String>, site_label: impl Into<String>) -> Self {
        Self {
            url: url.into(),
            site_label: site_label.into(),
            user_agent: BROWSER_USER_AGENT.to_string(),
            accept: JSON_ACCEPT.to_string(),
            referer: None,
            extra_headers: Vec::new(),
        }
    }

    pub fn with_accept(mut self, accept: impl Into<String>) -> Self {
        self.accept = accept.into();
        self
    }

    pub fn with_user_agent(mut self, user_agent: impl Into<String>) -> Self {
        self.user_agent = user_agent.into();
        self
    }

    pub fn with_referer(mut self, referer: impl Into<String>) -> Self {
        self.referer = Some(referer.into());
        self
    }

    pub fn with_header(mut self, name: impl Into<String>, value: impl Into<String>) -> Self {
        self.extra_headers.push((name.into(), value.into()));
        self
    }
}

fn looks_like_challenge(status: u16, body: &[u8]) -> bool {
    if status == 403 || status == 429 || status == 503 {
        return true;
    }
    let head = String::from_utf8_lossy(&body[..body.len().min(4096)]);
    head.contains("cf-mitigated") || head.contains("Just a moment...")
}

fn is_challenge_status(status: reqwest::StatusCode) -> bool {
    status == reqwest::StatusCode::FORBIDDEN
        || status == reqwest::StatusCode::TOO_MANY_REQUESTS
        || status == reqwest::StatusCode::SERVICE_UNAVAILABLE
}

/// Download a resource with a realistic browser request. When the direct HTTP
/// client is challenged (Cloudflare/WAF) or fails at the network level, retry
/// with the system `curl` binary, whose TLS stack is accepted by more sites.
pub async fn get_resource(
    client: &Client,
    request: &ResourceRequest,
) -> Result<(u16, Vec<u8>), String> {
    let mut reqwest_error: Option<String> = None;
    let mut reqwest_status: Option<u16> = None;

    let mut builder = client
        .get(&request.url)
        .header(reqwest::header::USER_AGENT, &request.user_agent)
        .header(reqwest::header::ACCEPT, &request.accept)
        .header(reqwest::header::ACCEPT_LANGUAGE, ACCEPT_LANGUAGE);
    if let Some(referer) = &request.referer {
        builder = builder.header(reqwest::header::REFERER, referer);
    }
    for (name, value) in &request.extra_headers {
        builder = builder.header(name.as_str(), value.as_str());
    }

    match builder.send().await {
        Ok(response) => {
            let status = response.status();
            let challenged =
                is_challenge_status(status) || response.headers().contains_key("cf-mitigated");
            if challenged {
                reqwest_status = Some(status.as_u16());
            } else {
                let code = status.as_u16();
                let bytes = response.bytes().await.map_err(|err| {
                    format!(
                        "Impossibile leggere la risposta di {}: {err}",
                        request.site_label
                    )
                })?;
                if status.is_success() && looks_like_challenge(code, &bytes) {
                    reqwest_status = Some(code);
                } else {
                    return Ok((code, bytes.to_vec()));
                }
            }
        }
        Err(err) => reqwest_error = Some(err.to_string()),
    }

    match curl_get(request).await {
        Ok((status, body)) => Ok((status, body)),
        Err(curl_error) => {
            if let Some(status) = reqwest_status {
                Err(format!(
                    "{} ha risposto con stato HTTP {status} e il download di riserva (curl) non è riuscito: {curl_error}",
                    request.site_label
                ))
            } else {
                Err(format!(
                    "Impossibile contattare {}: {}; tentativo con curl non riuscito: {curl_error}",
                    request.site_label,
                    reqwest_error.unwrap_or_else(|| "errore sconosciuto".to_string())
                ))
            }
        }
    }
}

async fn curl_get(request: &ResourceRequest) -> Result<(u16, Vec<u8>), String> {
    let request = request.clone();
    tauri::async_runtime::spawn_blocking(move || curl_get_blocking(&request))
        .await
        .map_err(|err| format!("Errore interno durante il download: {err}"))?
}

fn curl_get_blocking(request: &ResourceRequest) -> Result<(u16, Vec<u8>), String> {
    use std::process::Command;

    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or(0);
    let out_path =
        std::env::temp_dir().join(format!("musicapp-http-{}-{nanos}.tmp", std::process::id()));
    let out_path_arg = out_path.to_string_lossy().into_owned();

    let mut command = Command::new("curl");
    command.args([
        "--silent",
        "--show-error",
        "--location",
        "--compressed",
        "--max-time",
        "35",
        "--connect-timeout",
        "12",
        "--user-agent",
        request.user_agent.as_str(),
        "--header",
        &format!("Accept: {}", request.accept),
        "--header",
        &format!("Accept-Language: {ACCEPT_LANGUAGE}"),
    ]);
    if let Some(referer) = &request.referer {
        command.args(["--header", &format!("Referer: {referer}")]);
    }
    for (name, value) in &request.extra_headers {
        command.args(["--header", &format!("{name}: {value}")]);
    }
    command.args([
        "--output",
        &out_path_arg,
        "--write-out",
        "%{http_code}",
        "--",
        &request.url,
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let output = match command.output() {
        Ok(output) => output,
        Err(err) => {
            let _ = fs::remove_file(&out_path);
            return Err(format!("curl non disponibile: {err}"));
        }
    };
    let body = fs::read(&out_path).unwrap_or_default();
    let _ = fs::remove_file(&out_path);

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("curl terminato con stato {}", output.status)
        } else {
            stderr
        });
    }

    let status_text = String::from_utf8_lossy(&output.stdout);
    let status = status_text
        .trim()
        .parse::<u16>()
        .map_err(|_| "Risposta curl non valida.".to_string())?;
    Ok((status, body))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_challenge_statuses_and_markup() {
        assert!(looks_like_challenge(403, b""));
        assert!(looks_like_challenge(429, b""));
        assert!(looks_like_challenge(503, b""));
        assert!(looks_like_challenge(200, b"Just a moment..."));
        assert!(!looks_like_challenge(200, b"{\"ok\":true}"));
        assert!(!looks_like_challenge(404, b"not found"));
    }

    #[test]
    fn builds_resource_requests_with_headers() {
        let request = ResourceRequest::new("https://example.test/lyrics", "Example")
            .with_accept(HTML_ACCEPT)
            .with_user_agent(APP_USER_AGENT)
            .with_referer("https://example.test/")
            .with_header("Cookie", "a=b");
        assert_eq!(request.site_label, "Example");
        assert_eq!(request.accept, HTML_ACCEPT);
        assert_eq!(request.user_agent, APP_USER_AGENT);
        assert_eq!(request.referer.as_deref(), Some("https://example.test/"));
        assert_eq!(
            request.extra_headers,
            vec![("Cookie".to_string(), "a=b".to_string())]
        );
    }
}
