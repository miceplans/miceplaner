// 릴리스 빌드에서 Windows 콘솔 창이 함께 뜨지 않게 GUI 서브시스템으로 링크한다.
// 디버그 빌드는 로그 확인을 위해 콘솔을 유지한다.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
  miceplans_desktop_lib::run();
}
