// 실제 OS 창과 트레이를 검사한다. 웹앱, 업데이터, 키체인, 네트워크는 사용하지 않는다.
#[allow(dead_code)]
#[path = "../src/bridge.rs"]
mod bridge;

use std::time::Duration;

fn main() {
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    tauri::Builder::default()
        .on_window_event(bridge::hide_on_close)
        .setup(|app| {
            bridge::setup_tray(app)?;
            let window = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::External("about:blank".parse()?),
            )
            .title("MICEPLANNER 트레이 테스트")
            .inner_size(320., 160.)
            .build()?;
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                let visible = |expected| {
                    (0..50).any(|_| {
                        std::thread::sleep(Duration::from_millis(100));
                        window.is_visible().ok() == Some(expected)
                    })
                };
                if handle.tray_by_id("miceplans").is_none()
                    || !visible(true)
                    || window.close().is_err()
                    || !visible(false)
                {
                    eprintln!("트레이 생성 또는 닫기 실패");
                    handle.exit(1);
                    return;
                }
                bridge::open_main(&handle);
                if !visible(true) {
                    eprintln!("다시 열기 실패");
                    handle.exit(1);
                    return;
                }
                println!("트레이 생성, 닫기 후 숨김, 다시 열기 성공");
                handle.exit(0);
            });
            Ok(())
        })
        .run(context)
        .expect("트레이 테스트 실행 실패");
}
