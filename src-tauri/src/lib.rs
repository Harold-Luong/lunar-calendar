use calendar_core::{month_view, DayEntry, Month, Store};
use std::sync::Mutex;
use tauri::{Manager, State};

#[cfg(windows)]
pub mod astronomy;

type Database = Mutex<Store>;

#[tauri::command]
fn list_entries(db: State<'_, Database>) -> Result<Vec<DayEntry>, String> {
    db.lock()
        .map_err(|e| e.to_string())?
        .list()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_entry(db: State<'_, Database>, entry: DayEntry, auto: bool) -> Result<DayEntry, String> {
    db.lock().map_err(|e| e.to_string())?.save(entry, auto)
}

#[tauri::command]
fn calendar_month(
    date: Option<String>,
    offset: i32,
    first_day: u32,
    now: i64,
) -> Result<Month, String> {
    month_view(date.as_deref(), offset, first_day, now)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().setup(|app| {
        let dir = app.path().app_data_dir()?;
        std::fs::create_dir_all(&dir)?;
        let store = Store::open(&dir.join("calendar.sqlite3"))?;
        app.manage(Mutex::new(store));
        Ok(())
    });
    #[cfg(windows)]
    let builder =
        builder
            .manage(astronomy::Kernel::default())
            .invoke_handler(tauri::generate_handler![
                list_entries,
                save_entry,
                calendar_month,
                astronomy::astronomy_coverage,
                astronomy::get_astronomical_positions,
                astronomy::orbital_paths,
                astronomy::solar_paths
            ]);
    #[cfg(not(windows))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        list_entries,
        save_entry,
        calendar_month
    ]);
    builder
        .run(tauri::generate_context!())
        .expect("Không thể khởi động Lịch Việt");
}
