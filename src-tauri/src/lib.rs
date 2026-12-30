use calendar_core::{month_view, DayEntry, Month, Store};
use std::sync::Mutex;
use tauri::{Manager, State};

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
    tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let store = Store::open(&dir.join("calendar.sqlite3"))?;
            app.manage(Mutex::new(store));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_entries,
            save_entry,
            calendar_month
        ])
        .run(tauri::generate_context!())
        .expect("Không thể khởi động Lịch Việt");
}
