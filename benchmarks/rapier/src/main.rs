use fleet_rapier::Trial;
use std::{
    io::{self, Read},
    time::Instant,
};
fn main() {
    let mut json = String::new();
    io::stdin().read_to_string(&mut json).unwrap();
    if std::env::args().nth(1).as_deref() == Some("baseline") {
        let times = fleet_rapier::baseline(&json);
        let mut measured = times[10..].to_vec();
        measured.sort_by(f64::total_cmp);
        println!(
            "Current Sortie no collisions p50={:.3} p95={:.3} ms",
            measured[85], measured[161]
        );
        return;
    }
    let args: Vec<_> = std::env::args().collect();
    assert!(
        args.len() == 4 && matches!(args[3].as_str(), "ccd" | "discrete"),
        "usage: fleet-rapier <pairs-per-tick> <voxel|convex|box> <ccd|discrete>"
    );
    let batch: usize = args[1].parse().unwrap();
    let kind = &args[2];
    let ccd = args[3] == "ccd";
    let start = Instant::now();
    let mut trial = Trial::new(&json, kind, batch, ccd).unwrap();
    let init = start.elapsed().as_secs_f64() * 1000.;
    let ticks = if batch == 0 {
        180
    } else {
        50 + 2048usize.div_ceil(batch)
    };
    let mut times = vec![];
    for i in 0..ticks {
        let ms = trial.step();
        if i >= 10 {
            times.push(ms);
        }
    }
    let report = trial.report();
    let r: serde_json::Value = serde_json::from_str(&report).unwrap();
    assert_eq!(r["impulse_pairs"], if batch == 0 { 0 } else { 2048 });
    assert!(r["momentum_error"].as_f64().unwrap() < 1e-6);
    times.sort_by(f64::total_cmp);
    let p = |n| times[(times.len() * n) / 100];
    let mean = times.iter().sum::<f64>() / times.len() as f64;
    println!("batch={batch} shape={kind} ccd={ccd} init={init:.2} ms avg={mean:.3} median={:.3} p95={:.3} p99={:.3} max={:.3} over16ms={} {}",p(50),p(95),p(99),times.last().unwrap(),times.iter().filter(|v|**v>1000./60.).count(),trial.report());
}
