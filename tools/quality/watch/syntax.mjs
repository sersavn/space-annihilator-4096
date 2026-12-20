import { readFileSync,existsSync } from "node:fs";
import ts from "typescript";


export function syntaxErrors(files){
  const errors=[];
  for(const file of files){
    if(!existsSync(file)||!/[.](?:[cm]?[jt]sx?|json)$/.test(file)) continue;
    try{
      const text=readFileSync(file,"utf8");
      if(file.endsWith(".json")) JSON.parse(text);

      else {
        const source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest);
        for(const issue of source.parseDiagnostics){
          const line=source.getLineAndCharacterOfPosition(issue.start).line+1;
          errors.push(file+":"+line+" "+ts.flattenDiagnosticMessageText(issue.messageText," "));
        }
      }
    }catch(error){errors.push(file+" "+error.message);}
  }
  return errors;
}
