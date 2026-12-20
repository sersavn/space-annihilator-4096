// GPU timers are optional. Never wait for a query or reuse a disjoint result.
export function gpuTime(gl,report) {
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  if (!ext) return null
  let query, owner, active = false
  return {
    begin(frame) {
      if (gl.isContextLost()) { query = null; return }
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT)
      if (query) {
        if (!disjoint && !gl.getQueryParameter(query,gl.QUERY_RESULT_AVAILABLE)) return
        if (!disjoint) {
          const ms=gl.getQueryParameter(query,gl.QUERY_RESULT)/1e6
          if(owner)owner.gpu=ms
          report('gpu',ms)
        }
        gl.deleteQuery(query)
        query = null
      }
      if (disjoint) return
      owner=frame
      query = gl.createQuery()
      if (query) {
        gl.beginQuery(ext.TIME_ELAPSED_EXT,query)
        active = true
      }
    },
    end() {
      if (active) gl.endQuery(ext.TIME_ELAPSED_EXT)
      active = false
    }
  }
}

// Instrument only this renderer's context. Count API calls, not driver internals.
export function resourceCounters(gl,count) {
  const keys={bufferData:'buffers',texImage2D:'uploads',texSubImage2D:'uploads',compileShader:'shaders'}
  for(const [name,key] of Object.entries(keys)){
    const call=gl[name].bind(gl)
    gl[name]=(...args)=>{
      count(key,1)
      return call(...args)
    }
  }
}
