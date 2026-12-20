const presets={
  performance:[50,250,1000],
  balanced:[100,500,2000],
  quality:[180,800,3000]
}

export function detailSettings(onChange){
  const dialog=document.getElementById('detail')
  const open=document.getElementById('lod')
  const select=dialog.querySelector('select')
  const fields=Array.from(dialog.querySelectorAll('input'))
  const settings={preset:'balanced',metres:presets.balanced}
  function fill(values){
    fields.forEach((field,i)=>{
      field.value=values[i]
      field.setCustomValidity('')
    })
  }
  open.onclick=()=>{
    select.value=settings.preset
    fill(settings.metres)
    dialog.showModal()
  }
  dialog.querySelector('[type=button]').onclick=()=>dialog.close()
  select.onchange=()=>{
    if(presets[select.value])fill(presets[select.value])
    else fields[0].focus()
  }
  for(const field of fields)field.oninput=()=>{
    select.value='custom'
    for(const input of fields)input.setCustomValidity('')
  }
  dialog.querySelector('form').onsubmit=event=>{
    event.preventDefault()
    const values=fields.map(field=>field.valueAsNumber)
    const invalid=values.findIndex((v,i)=>i>0 && v<=values[i-1])
    if(invalid>=0){
      fields[invalid].setCustomValidity('Дистанция должна быть больше предыдущей')
      fields[invalid].reportValidity()
      return
    }
    settings.preset=select.value
    settings.metres=values
    open.textContent='LOD · '+select.selectedOptions[0].text
    dialog.close()
    onChange()
  }
  return settings
}
