use super::Lunar;
use chrono::{Datelike, NaiveDate};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, sync::LazyLock};

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Holiday,
    Compensatory,
    Swapped,
    Working,
    Weekend,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Schedule {
    kind: Kind,
    name: String,
}

// Public-sector schedule, assuming Saturday and Sunday off. Sources in README.md.
static ANNUAL: LazyLock<BTreeMap<String, Schedule>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("holidays.json")).expect("Invalid holiday schedule")
});

pub(super) fn events(date: NaiveDate, key: &str, lunar: &Lunar) -> (String, Option<Schedule>) {
    let year = date.year();
    let solar = match (date.day(), date.month()) {
        (1, 1) => "Tết Dương lịch",
        (14, 2) => "Lễ Tình nhân",
        (8, 3) => "Quốc tế Phụ nữ",
        (30, 4) => "Ngày Chiến thắng",
        (1, 5) => "Quốc tế Lao động",
        (1, 6) => "Quốc tế Thiếu nhi",
        (27, 7) if year >= 2027 => "Ngày Tổ quốc tri ân và Ngày Thương binh, liệt sĩ",
        (27, 7) => "Ngày Thương binh, liệt sĩ",
        (2, 9) => "Quốc khánh",
        (20, 10) => "Phụ nữ Việt Nam",
        (20, 11) => "Nhà giáo Việt Nam",
        (24, 11) if year >= 2026 => "Ngày Văn hóa Việt Nam",
        (22, 12) => "Ngày Quân đội",
        (24, 12) => "Đêm Giáng sinh",
        (25, 12) => "Giáng sinh",
        _ => "",
    };
    let traditional = match (lunar.day, lunar.month) {
        _ if lunar.leap_month => "",
        (1, 1) => "Tết Nguyên đán",
        (2, 1) => "Mùng 2 Tết",
        (3, 1) => "Mùng 3 Tết",
        (15, 1) => "Tết Nguyên tiêu",
        (10, 3) => "Giỗ Tổ Hùng Vương",
        (15, 4) => "Lễ Phật đản",
        (5, 5) => "Tết Đoan ngọ",
        (15, 7) => "Lễ Vu Lan",
        (15, 8) => "Tết Trung thu",
        (23, 12) => "Ông Công ông Táo",
        _ => "",
    };
    let holiday = [solar, traditional]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");

    // The dated schedule takes priority, including weekends and working Saturdays.
    let schedule = ANNUAL.get(key).cloned().or_else(|| {
        if year < 2026 {
            return None;
        }
        let fixed = match (date.day(), date.month()) {
            (1, 1) | (30, 4) | (1, 5) | (2, 9) | (24, 11) => solar,
            (27, 7) if year >= 2027 => solar,
            _ if !lunar.leap_month && matches!((lunar.day, lunar.month), (1, 1) | (10, 3)) => {
                traditional
            }
            _ => return None,
        };
        Some(Schedule {
            kind: Kind::Holiday,
            name: fixed.into(),
        })
    });
    (holiday, schedule)
}

#[cfg(test)]
mod tests {
    use super::{Kind::*, *};
    use crate::{day_info, parse_day};

    fn kind(key: &str) -> Option<Kind> {
        day_info(parse_day(key).unwrap())
            .schedule
            .map(|item| item.kind)
    }

    #[test]
    fn effective_dates_and_observances() {
        assert_eq!(kind("2025-11-24"), None);
        assert_eq!(kind("2026-11-24"), Some(Holiday));
        assert_eq!(kind("2026-07-27"), None);
        assert_eq!(kind("2027-07-27"), Some(Holiday));
        assert_eq!(kind("2027-04-16"), Some(Holiday));
        assert_eq!(kind("2027-12-25"), None);
        assert_eq!(kind("2028-07-27"), Some(Holiday));
        assert_eq!(kind("2028-09-03"), None);
    }

    #[test]
    fn days_off_and_working_saturdays() {
        for key in ANNUAL.keys() {
            assert!(parse_day(key).is_ok(), "{key}");
        }
        for (year, holidays, total, working) in [(2026, 12, 26, 2), (2027, 13, 23, 0)] {
            let first = NaiveDate::from_ymd_opt(year, 1, 1).unwrap();
            let days: Vec<_> = first
                .iter_days()
                .take_while(|d| d.year() == year)
                .filter_map(|d| day_info(d).schedule.map(|s| s.kind))
                .collect();
            assert_eq!(days.iter().filter(|&&k| k == Holiday).count(), holidays);
            assert_eq!(days.iter().filter(|&&k| k == Working).count(), working);
            assert_eq!(days.len() - working, total);
        }
        assert_eq!(kind("2026-01-10"), Some(Working));
        assert_eq!(kind("2026-08-31"), Some(Swapped));
        assert_eq!(kind("2026-04-27"), Some(Compensatory));
        assert_eq!(kind("2027-05-03"), Some(Compensatory));
        assert_eq!(kind("2027-02-06"), Some(Holiday));
        assert_eq!(kind("2027-02-10"), Some(Compensatory));
        assert_eq!(kind("2027-02-11"), None);
        assert_eq!(kind("2027-09-03"), Some(Holiday));
        assert_eq!(kind("2027-09-04"), Some(Weekend));
    }
}
