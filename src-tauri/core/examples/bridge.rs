//! Playwright transport. No network listener or desktop APIs in the app.
use calendar_core::{month_view, Store};
use serde_json::{json, Value};
use std::{io, path::Path};

fn main() {
    let store = Store::open(Path::new(":memory:")).unwrap();
    for line in io::stdin().lines() {
        let call: Value = serde_json::from_str(&line.unwrap()).unwrap();
        let args = &call["args"];
        let result = match call["command"].as_str().unwrap() {
            "list_entries" => json!(store.list().unwrap()),
            "save_entry" => json!(store
                .save(
                    serde_json::from_value(args["entry"].clone()).unwrap(),
                    args["auto"].as_bool().unwrap()
                )
                .unwrap()),
            "calendar_month" => json!(month_view(
                args["date"].as_str(),
                args["offset"].as_i64().unwrap() as i32,
                args["firstDay"].as_u64().unwrap() as u32,
                args["now"].as_i64().unwrap()
            )
            .unwrap()),
            _ => panic!("Unknown command"),
        };
        println!("{result}");
    }
}
