if (process.argv.includes('--architecture')) {
  const {architecture,printArchitecture}=await import('./architecture.mjs')
  const result=architecture()
  printArchitecture(result)
  if(result.issues.length) process.exitCode=1
} else {
  await import('../tools/quality/index.mjs')
}
