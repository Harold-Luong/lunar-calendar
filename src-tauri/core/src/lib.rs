mod holidays;
mod storage;
mod years;

use chrono::{DateTime, Datelike, Days, Months, NaiveDate, TimeDelta};
use serde::Serialize;
pub use storage::{DayEntry, Store};
use years::YEARS;

pub const MIN_YEAR: i32 = 1900;
pub const MAX_YEAR: i32 = 2198;
const INVALID: &str = "Ngày ngoài phạm vi hỗ trợ";

fn parse_day(key: &str) -> Result<NaiveDate, String> {
    let date = key.parse::<NaiveDate>().map_err(|_| INVALID)?;
    if date.to_string() != key || !(MIN_YEAR..=MAX_YEAR).contains(&date.year()) {
        return Err(INVALID.into());
    }
    Ok(date)
}

#[derive(Serialize, Debug)]
pub struct Lunar {
    day: u32,
    month: u32,
    leap_month: bool,
    year_name: String,
}

fn lunar_date(date: NaiveDate) -> Lunar {
    const CAN: [&str; 10] = [
        "Giáp", "Ất", "Bính", "Đinh", "Mậu", "Kỷ", "Canh", "Tân", "Nhâm", "Quý",
    ];
    const CHI: [&str; 12] = [
        "Tý", "Sửu", "Dần", "Mão", "Thìn", "Tỵ", "Ngọ", "Mùi", "Thân", "Dậu", "Tuất", "Hợi",
    ];
    // Boundary cells in January 2199 still belong to lunar year 2198.
    let mut year = date.year().min(MAX_YEAR);
    let tet = |y: i32| NaiveDate::from_yo_opt(y, YEARS[(y - 1899) as usize].0 + 1).unwrap();
    if date < tet(year) {
        year -= 1;
    }
    let (_, lengths, leap) = YEARS[(year - 1899) as usize];
    let mut remaining = (date - tet(year)).num_days() as u32;
    let mut index = 0;
    loop {
        let length = 29 + u32::from((lengths >> index) & 1);
        if remaining < length {
            break;
        }
        remaining -= length;
        index += 1;
    }
    let month = if leap > 0 && index >= leap {
        index
    } else {
        index + 1
    };
    Lunar {
        day: remaining + 1,
        month,
        leap_month: leap > 0 && index == leap,
        year_name: format!(
            "{} {}",
            CAN[(year as usize + 6) % 10],
            CHI[(year as usize + 8) % 12]
        ),
    }
}

#[derive(Serialize)]
pub struct Day {
    key: String,
    day: u32,
    month: u32,
    year: i32,
    weekday: u32,
    lunar: Lunar,
    holiday: String,
    schedule: Option<holidays::Schedule>,
    enabled: bool,
}

fn day_info(date: NaiveDate) -> Day {
    let lunar = lunar_date(date);
    let key = date.to_string();
    let (holiday, schedule) = holidays::events(date, &key, &lunar);
    Day {
        key,
        day: date.day(),
        month: date.month(),
        year: date.year(),
        weekday: date.weekday().num_days_from_sunday(),
        holiday,
        schedule,
        lunar,
        enabled: (MIN_YEAR..=MAX_YEAR).contains(&date.year()),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Month {
    today: String,
    selected: String,
    grid: Vec<Day>,
    min_year: i32,
    max_year: i32,
}

pub fn month_view(
    date: Option<&str>,
    offset: i32,
    first_day: u32,
    now: i64,
) -> Result<Month, String> {
    if first_day > 1 || offset.unsigned_abs() > 3600 {
        return Err(INVALID.into());
    }
    let today = DateTime::from_timestamp_millis(now)
        .and_then(|t| t.checked_add_signed(TimeDelta::hours(7)))
        .ok_or(INVALID)?
        .date_naive();
    let date = date.map(parse_day).transpose()?.unwrap_or(today);
    let step = Months::new(offset.unsigned_abs());
    let selected = if offset < 0 {
        date.checked_sub_months(step)
    } else {
        date.checked_add_months(step)
    }
    .filter(|d| (MIN_YEAR..=MAX_YEAR).contains(&d.year()))
    .ok_or(INVALID)?;
    let first = selected.with_day(1).unwrap();
    let padding = (first.weekday().num_days_from_sunday() + 7 - first_day) % 7;
    let start = first - Days::new(padding.into());
    let count = ((first + Months::new(1)) - start).num_days() as u64;
    let grid = (0..count.div_ceil(7) * 7)
        .map(|i| day_info(start + Days::new(i)))
        .collect();
    Ok(Month {
        today: today.to_string(),
        selected: selected.to_string(),
        grid,
        min_year: MIN_YEAR,
        max_year: MAX_YEAR,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn vietnamese_new_year() {
        for key in [
            "2007-02-17",
            "2024-02-10",
            "2025-01-29",
            "2026-02-17",
            "2027-02-06",
        ] {
            let day = day_info(parse_day(key).unwrap());
            assert_eq!((day.lunar.day, day.lunar.month), (1, 1));
            assert_eq!(day.holiday, "Tết Nguyên đán");
        }
        let lunar = lunar_date(parse_day("2026-12-30").unwrap());
        assert_eq!(
            (lunar.day, lunar.month, lunar.year_name.as_str()),
            (22, 11, "Bính Ngọ")
        );
    }

    #[test]
    fn leap_month() {
        for (date, leap) in [("2025-06-25", false), ("2025-07-25", true)] {
            let lunar = lunar_date(parse_day(date).unwrap());
            assert_eq!((lunar.day, lunar.month, lunar.leap_month), (1, 6, leap));
        }
    }

    #[test]
    fn weeks_and_month_edges() {
        let month = |key, offset, first| month_view(Some(key), offset, first, 0).unwrap();
        assert_eq!(month("2024-01-31", 1, 1).selected, "2024-02-29");
        assert_eq!(month("2026-01-31", -1, 1).selected, "2025-12-31");
        let grid = month("2026-03-04", 0, 1).grid;
        assert_eq!(grid.len(), 42);
        assert_eq!(grid[0].key, "2026-02-23");
        assert_eq!(grid[41].key, "2026-04-05");
        assert_eq!(month("2026-03-04", 0, 0).grid[0].key, "2026-03-01");
        assert!(!month("2198-12-31", 0, 1).grid.last().unwrap().enabled);
        assert!(month_view(Some("1900-01-01"), -1, 1, 0).is_err());
    }

    #[test]
    fn vietnam_midnight() {
        let now = DateTime::parse_from_rfc3339("2026-12-31T17:00:00Z")
            .unwrap()
            .timestamp_millis();
        assert_eq!(month_view(None, 0, 1, now - 1).unwrap().today, "2026-12-31");
        assert_eq!(month_view(None, 0, 1, now).unwrap().today, "2027-01-01");
    }
}
