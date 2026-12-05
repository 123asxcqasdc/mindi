//! MiNdi backend. Privileged work (filesystem, processes, network) happens here,
//! behind small typed commands. The frontend gets no shell or arbitrary file access.

pub mod app_info;
pub mod commands;
pub mod java;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::get_paths,
            commands::detect_java,
        ])
        .run(tauri::generate_context!())
        .expect("error while running MiNdi");
}
