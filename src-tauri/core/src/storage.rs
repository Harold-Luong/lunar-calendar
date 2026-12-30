use crate::parse_day;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Deserialize, Serialize, PartialEq)]
pub struct DayEntry {
    pub date: String,
    pub note: String,
    pub color: Option<u8>,
}

pub struct Store(Connection);

impl Store {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS entries (
                date TEXT PRIMARY KEY NOT NULL,
                note TEXT NOT NULL,
                color INTEGER CHECK(color BETWEEN 0 AND 9)
            );",
        )?;
        Ok(Self(db))
    }

    pub fn list(&self) -> rusqlite::Result<Vec<DayEntry>> {
        let mut query = self
            .0
            .prepare("SELECT date, note, color FROM entries ORDER BY date")?;
        let rows = query.query_map([], |row| {
            Ok(DayEntry {
                date: row.get(0)?,
                note: row.get(1)?,
                color: row.get(2)?,
            })
        })?;
        rows.collect()
    }

    fn next_color(&self, month: &str) -> rusqlite::Result<u8> {
        let mut counts = [0u32; 10];
        let mut query = self.0.prepare(
            "SELECT color, COUNT(*) FROM entries WHERE substr(date, 1, 7) = ?1
             AND color IS NOT NULL GROUP BY color",
        )?;
        let mut rows = query.query([month])?;
        while let Some(row) = rows.next()? {
            counts[usize::from(row.get::<_, u8>(0)?)] = row.get(1)?;
        }
        Ok((0..10).min_by_key(|&i| counts[i]).unwrap() as u8)
    }

    pub fn save(&self, mut entry: DayEntry, auto: bool) -> Result<DayEntry, String> {
        parse_day(&entry.date)?;
        if entry.color.is_some_and(|c| c > 9) || entry.note.chars().count() > 4000 {
            return Err("Dữ liệu không hợp lệ".into());
        }
        entry.note = entry.note.trim().to_owned();
        if auto {
            entry.color = Some(
                self.next_color(&entry.date[..7])
                    .map_err(|e| e.to_string())?,
            );
        }
        let DayEntry { date, note, color } = &entry;
        let result = if color.is_none() && note.is_empty() {
            self.0
                .execute("DELETE FROM entries WHERE date = ?1", [date])
        } else {
            self.0.execute(
                "INSERT INTO entries(date, note, color) VALUES (?1, ?2, ?3)
                 ON CONFLICT(date) DO UPDATE SET note = excluded.note, color = excluded.color",
                params![date, note, color],
            )
        };
        result.map(|_| entry).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(note: &str, color: Option<u8>) -> DayEntry {
        DayEntry {
            date: "2026-12-30".into(),
            note: note.into(),
            color,
        }
    }

    #[test]
    fn updates_note_and_day_off_independently() {
        let db = Store::open(Path::new(":memory:")).unwrap();
        for (note, color) in [("Nghỉ phép", None), ("Nghỉ phép", Some(0)), ("", Some(9))] {
            db.save(entry(note, color), false).unwrap();
            assert_eq!(db.list().unwrap(), vec![entry(note, color)]);
        }
        db.save(entry(" ", None), false).unwrap();
        assert!(db.list().unwrap().is_empty());
    }

    #[test]
    fn rejects_invalid_entries() {
        let db = Store::open(Path::new(":memory:")).unwrap();
        let mut invalid = entry("Test", None);
        invalid.date = "2025-02-29".into();
        assert!(db.save(invalid, false).is_err());
        assert!(db.save(entry("Test", Some(10)), false).is_err());
        assert!(db.save(entry(&"x".repeat(4001), None), false).is_err());
        assert!(db.list().unwrap().is_empty());
    }

    #[test]
    fn chooses_least_used_color_in_month() {
        let db = Store::open(Path::new(":memory:")).unwrap();
        for (date, expected) in [("2026-12-30", 0), ("2026-12-29", 1), ("2027-01-01", 0)] {
            let mut item = entry("", None);
            item.date = date.into();
            assert_eq!(db.save(item, true).unwrap().color, Some(expected));
        }
    }
}
