// Keep one review in history, even when several isolated CLI processes share the work.
export async function runBatches(batches,limit,signal,execute,progress=()=>{}){
  const results=[],controller=new AbortController();
  const abort=()=>controller.abort();
  signal.throwIfAborted();
  signal.addEventListener("abort",abort,{once:true});
  let next=0,done=0,failure;
  progress(0,batches.length);
  async function worker(){
    while(next<batches.length && !controller.signal.aborted){
      const index=next++;
      try{
        results[index]=await execute(batches[index],controller.signal);
        progress(++done,batches.length);
      }catch(error){
        failure??=error;
        abort();
      }
    }
  }
  try{
    await Promise.all(Array.from({length:Math.min(limit,batches.length)},worker));
    signal.throwIfAborted();
    if(failure) throw failure;
    return {
      verdict:results.every(r=>r.verdict==="pass")?"pass":"fail",
      summary:results.map(r=>r.summary).join("\n"),
      findings:results.flatMap(r=>r.findings),paths:results.flatMap(r=>r.paths),
      tokens:results.reduce((total,r)=>total+r.tokens,0),parts:done,
    };
  }finally{signal.removeEventListener("abort",abort);}
}
