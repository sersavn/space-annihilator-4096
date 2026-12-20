export function schedule(now,reviewOnly=false) {
  if (reviewOnly) return [{mode:"report",due:now}];
  return [{mode:"impact",due:now+250},{mode:"fast",due:now+5000},{mode:"full",due:now+30000}];
}

