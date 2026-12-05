//! MiNdi backend. Privileged work (filesystem, processes, network) happens here, behind typed commands.
//! The frontend gets no shell or arbitrary file access.

pub mod app_info;
pub mod commands;
pub mod download;
pub mod error;
pub mod java;
pub mod launch;
pub mod paths;
pub mod profiles;
pub mod releases;
pub mod runtime;
pub mod state;
pub mod versions;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(state::AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::get_paths,
            commands::detect_java,
            commands::install_java,
            commands::list_releases,
            commands::list_installed,
            commands::install_version,
            commands::cancel_download,
            commands::delete_version,
            commands::list_profiles,
            commands::create_profile,
            commands::update_profile,
            commands::delete_profile,
            commands::set_active_profile,
            commands::launch_profile,
            commands::run_status,
            commands::get_logs,
            commands::clear_logs,
        ])
        .run(tauri::generate_context!())
        .expect("error while running MiNdi");
}
