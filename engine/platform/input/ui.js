// Keep the underlying HUD state intact, including independently toggled diagnostics.
addEventListener('keydown',event=>{
  if(event.code!=='KeyH'||event.repeat||event.ctrlKey||event.metaKey||event.altKey)return
  if(event.target.isContentEditable||event.target.closest?.('input,select,textarea,dialog'))return
  if(document.querySelector('#launch:disabled'))return
  document.body.classList.toggle('hide-ui')
  event.preventDefault()
})
