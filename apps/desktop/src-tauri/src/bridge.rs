//! 데스크톱 브리지 (명세 F-11). 외부 에이전트가 맡긴 명령을 서버에서 가져와 실행하고 결과를 보낸다.
//! 기기 토큰은 웹 화면이 등록 직후 한 번 넘기며, OS 키체인에만 둔다. 명령은 허용 목록(Action)만 받는다.
//! 상시 연결 없이 짧은 요청으로 확인한다: 평소 15초, 명령을 처리한 뒤 1분 동안은 2초 간격.

use reqwest::{Client, StatusCode};
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tauri::Manager;
use tokio::sync::Notify;
use uuid::Uuid;

const IDLE_POLL: Duration = Duration::from_secs(15);
const BUSY_POLL: Duration = Duration::from_secs(2);
const BUSY_FOR: Duration = Duration::from_secs(60);

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Device {
    device_id: Uuid,
    token: String,
}

/// 빌드할 때 정한 API 주소. HTTPS일 때만 브리지를 켠다(개발 빌드의 http 주소에서는 꺼진다).
fn api_origin() -> Option<reqwest::Url> {
    let url = reqwest::Url::parse(option_env!("NEXT_PUBLIC_API_URL")?).ok()?;
    (url.scheme() == "https"
        && url.path() == "/"
        && url.query().is_none()
        && url.fragment().is_none()
        && url.username().is_empty()
        && url.password().is_none())
    .then_some(url)
}

// 개발·운영 빌드가 서로 다른 API에 등록된 기기 토큰을 읽지 않도록 구분한다.
fn entry(origin: &reqwest::Url) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new("com.miceplans.desktop.bridge", origin.as_str())
}

/// 서버가 발급하는 형식(`mice_device_` + base64url 43자)만 받는다.
fn valid_token(token: &str) -> bool {
    token.strip_prefix("mice_device_").is_some_and(|s| {
        s.len() == 43 && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    })
}

fn save_device(account: &keyring::Entry, device: &Device) -> Result<(), &'static str> {
    if !valid_token(&device.token) {
        return Err("토큰 형식 오류");
    }
    let data = serde_json::to_string(device).map_err(|_| "등록 형식 오류")?;
    account.set_password(&data).map_err(|_| "키체인 저장 실패")
}

fn load_device() -> Option<Device> {
    let raw = entry(&api_origin()?).ok()?.get_password().ok()?;
    serde_json::from_str(&raw).ok()
}

fn forget_device() {
    if let Some(Ok(account)) = api_origin().map(|url| entry(&url)) {
        let _ = account.delete_credential();
    }
}

/// 등록되면 대기 중인 브리지 루프를 깨운다.
fn registered() -> &'static Notify {
    static REGISTERED: OnceLock<Notify> = OnceLock::new();
    REGISTERED.get_or_init(Notify::new)
}

#[derive(Serialize)]
pub struct Status {
    supported: bool,
    device_id: Option<Uuid>,
}

/// 웹 화면이 등록이 필요한지 확인한다. 토큰은 돌려주지 않는다.
#[tauri::command]
pub async fn bridge_status() -> Status {
    let device_id = tauri::async_runtime::spawn_blocking(|| load_device().map(|d| d.device_id))
        .await
        .ok()
        .flatten();
    Status { supported: api_origin().is_some(), device_id }
}

/// 웹 화면이 서버에서 받은 기기 토큰을 키체인에 넣는다. 이후 토큰은 Rust만 읽는다.
#[tauri::command]
pub async fn bridge_register(device_id: Uuid, token: String) -> Result<(), String> {
    let device = Device { device_id, token };
    tauri::async_runtime::spawn_blocking(move || {
        let account = entry(&api_origin().ok_or("HTTPS API 설정 필요")?).map_err(|_| "키체인 접근 실패")?;
        save_device(&account, &device)
    })
    .await
    .map_err(|_| "등록 실패".to_string())?
    .map_err(String::from)?;
    registered().notify_one();
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Command {
    id: Uuid,
    command: Action,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Action {
    Ping,
}

#[derive(Serialize)]
struct Info {
    app_version: String,
    os: &'static str,
}

fn info(version: &str) -> Info {
    Info { app_version: version.into(), os: std::env::consts::OS }
}

#[derive(Debug, PartialEq)]
enum Outcome {
    /// 할 일이 없다.
    Idle,
    /// 명령을 가져왔거나 결과를 보냈다. 바로 다음 단계를 진행한다.
    Worked,
    /// 서버가 기기를 모른다(끊김). 토큰을 지우고 다시 등록될 때까지 기다린다.
    Revoked,
}

struct Bridge {
    client: Client,
    base: String,
    device: Device,
    version: String,
    pending: Option<(Uuid, Info)>,
}

impl Bridge {
    async fn step(&mut self) -> Result<Outcome, ()> {
        let response = if let Some((id, result)) = &self.pending {
            self.client.post(format!("{}/{id}/result", self.base)).bearer_auth(&self.device.token).json(result).send().await
        } else {
            self.client.get(format!("{}/next", self.base)).bearer_auth(&self.device.token).send().await
        }
        .map_err(|_| ())?;
        match (self.pending.is_some(), response.status()) {
            (_, StatusCode::UNAUTHORIZED) => Ok(Outcome::Revoked),
            // 결과가 기록됐거나(204), 이미 끝났거나 만료됐다(409). 어느 쪽이든 다시 보내지 않는다.
            (true, StatusCode::NO_CONTENT | StatusCode::CONFLICT) => {
                self.pending = None;
                Ok(Outcome::Worked)
            }
            (false, StatusCode::NO_CONTENT) => Ok(Outcome::Idle),
            (false, StatusCode::OK) => {
                let cmd: Command = response.json().await.map_err(|_| ())?;
                let result = match cmd.command {
                    Action::Ping => info(&self.version),
                };
                self.pending = Some((cmd.id, result));
                Ok(Outcome::Worked)
            }
            _ => Err(()),
        }
    }
}

#[derive(Default)]
struct Backoff(u64);

impl Backoff {
    fn next_delay(&mut self) -> Duration {
        self.0 = (self.0 * 2).clamp(1, 60);
        Duration::from_secs(self.0)
    }
}

fn client_builder() -> reqwest::ClientBuilder {
    // aws-lc-rs는 Windows 빌드에 cmake·NASM이 필요해 ring을 쓴다. 서버와의 TLS 1.3(X25519)에는 충분하다.
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    Client::builder().https_only(true).redirect(reqwest::redirect::Policy::none()).timeout(Duration::from_secs(20))
}

async fn run(version: String) {
    let Some(url) = api_origin() else { return };
    let Ok(client) = client_builder().build() else { return };
    loop {
        let Some(device) = tauri::async_runtime::spawn_blocking(load_device).await.ok().flatten() else {
            registered().notified().await;
            continue;
        };
        let mut bridge = Bridge { client: client.clone(), base: format!("{url}v1/commands"), device, version: version.clone(), pending: None };
        let mut wait = Backoff::default();
        let mut busy_until = Instant::now();
        loop {
            match bridge.step().await {
                Ok(Outcome::Worked) => {
                    wait = Backoff::default();
                    busy_until = Instant::now() + BUSY_FOR;
                }
                Ok(Outcome::Idle) => {
                    wait = Backoff::default();
                    tokio::time::sleep(if Instant::now() < busy_until { BUSY_POLL } else { IDLE_POLL }).await;
                }
                Ok(Outcome::Revoked) => {
                    let _ = tauri::async_runtime::spawn_blocking(forget_device).await;
                    break;
                }
                Err(()) => tokio::time::sleep(wait.next_delay()).await,
            }
        }
    }
}

pub fn hide_on_close(window: &tauri::Window, event: &tauri::WindowEvent) {
    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
        if window.label() == "main" && window.hide().is_ok() {
            api.prevent_close();
        }
    }
}

pub fn open_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn setup(app: &tauri::App) -> tauri::Result<()> {
    setup_tray(app)?;
    tauri::async_runtime::spawn(run(app.package_info().version.to_string()));
    Ok(())
}

/// 창을 닫아도 트레이에 남아 명령을 받는다. 트레이에서 다시 열거나 종료한다.
pub fn setup_tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::{menu::MenuBuilder, tray::TrayIconBuilder};
    let about = info(&app.package_info().version.to_string());
    let menu = MenuBuilder::new(app).text("open", "MICEPLANNER 열기").text("exit", "종료").build()?;
    TrayIconBuilder::with_id("miceplans")
        .icon(app.default_window_icon().expect("앱 아이콘").clone())
        .tooltip(format!("MICEPLANNER {} ({})", about.app_version, about.os))
        .menu(&menu)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => open_main(app),
            "exit" => app.exit(0),
            _ => {}
        })
        .build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retry_intervals() {
        let mut wait = Backoff::default();
        assert_eq!(std::array::from_fn(|_| wait.next_delay().as_secs()), [1, 2, 4, 8, 16, 32, 60, 60]);
    }

    #[test]
    fn allowlist() {
        let mut cmd = serde_json::json!({"id":Uuid::nil(),"command":"ping"});
        assert!(serde_json::from_value::<Command>(cmd.clone()).is_ok());
        cmd["command"] = "shell".into();
        assert!(serde_json::from_value::<Command>(cmd.clone()).is_err());
        cmd["command"] = "ping".into();
        cmd["args"] = "extra".into();
        assert!(serde_json::from_value::<Command>(cmd).is_err());
    }

    #[test]
    fn token_format() {
        assert!(valid_token(&format!("mice_device_{}", "a".repeat(43))));
        assert!(valid_token(&format!("mice_device_{}", "A-_9".repeat(10) + "abc")));
        assert!(!valid_token(&format!("mice_access_{}", "a".repeat(43))));
        assert!(!valid_token(&format!("mice_device_{}", "a".repeat(42))));
        assert!(!valid_token(&format!("mice_device_{}", "a/".repeat(21) + "a")));
    }
}

/// 실제 NestJS API와 HTTPS로 주고받는다. apps/api/test/bridge-rust.spec.ts가 서버·인증서·기기 토큰을 준비하고 실행한다.
#[cfg(test)]
#[test]
#[ignore = "NestJS HTTPS 통합 테스트에서 실행"]
fn rust_roundtrip() {
    let url = reqwest::Url::parse(&std::env::var("TEST_BRIDGE_URL").unwrap()).unwrap();
    assert_eq!(url.scheme(), "https");
    assert_eq!(url.host_str(), Some("127.0.0.1"));
    let cert = reqwest::Certificate::from_pem(std::env::var("TEST_BRIDGE_CERT").unwrap().as_bytes()).unwrap();
    let account = keyring::Entry::new("com.miceplans.desktop.bridge.test", url.as_str()).unwrap();
    assert!(matches!(account.get_password(), Err(keyring::Error::NoEntry)));
    let input = Device {
        device_id: std::env::var("TEST_BRIDGE_DEVICE").unwrap().parse().unwrap(),
        token: std::env::var("TEST_BRIDGE_TOKEN").unwrap(),
    };
    save_device(&account, &input).unwrap();
    let raw = account.get_password();
    account.delete_credential().unwrap();
    assert!(matches!(account.get_password(), Err(keyring::Error::NoEntry)));
    let device = serde_json::from_str(&raw.unwrap()).unwrap();
    tauri::async_runtime::block_on(async {
        let mut bridge = Bridge {
            client: client_builder().tls_certs_only([cert]).build().unwrap(),
            base: format!("{url}v1/commands"),
            version: "1.2.3".into(),
            pending: None,
            device,
        };
        assert_eq!(bridge.step().await, Ok(Outcome::Worked));
        let pending_id = bridge.pending.as_ref().unwrap().0;
        // 결과 전송이 실패하면(잘못된 토큰 → 401) 결과를 버리지 않고 끊긴 것으로 알린다.
        let token = std::mem::replace(&mut bridge.device.token, "mice_device_wrong".into());
        assert_eq!(bridge.step().await, Ok(Outcome::Revoked));
        assert_eq!(bridge.pending.as_ref().unwrap().0, pending_id);
        bridge.device.token = token;
        assert_eq!(bridge.step().await, Ok(Outcome::Worked));
        assert!(bridge.pending.is_none());
        assert_eq!(bridge.step().await, Ok(Outcome::Idle));
    });
}
