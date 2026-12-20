import {execFileSync} from "node:child_process";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

function git(args,env=process.env) {
  return execFileSync("git",args,{env,stdio:["ignore","pipe","pipe"],encoding:"utf8",maxBuffer:64*1024*1024}).trimEnd();
}

function inspect(tree,head) {
  const files=git(["diff","--name-only","--no-renames","-z",head,tree]).split("\0").filter(Boolean);
  if(!files.length) throw Error("Нет изменений для публикации.");
  for(const file of files){
    if(/[\x00-\x1f\x7f]/.test(file) || /(^|\/)(\.env(\..*)?|\.npmrc|\.netrc|id_rsa|id_ed25519|credentials\.json|.*\.(pem|key|p12|pfx))$/i.test(file))
      throw Error("Проверьте файл вручную: "+JSON.stringify(file));
  }
  const diff=git(["diff","--no-ext-diff","--no-textconv","-U0",head,tree]);
  if(/^\+.*(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[\w]{30,}|github_pat_[\w]{40,}|AKIA[A-Z0-9]{16})/m.test(diff))
    throw Error("В изменениях обнаружен возможный секрет.");
  return files;
}

// Build the proposed tree without staging anything in the developer's index.
export function prepare(origin) {
  if(git(["branch","--show-current"])!=="main") throw Error("Публикация доступна только из main.");
  if(git(["remote","get-url","--push","--all","origin"])!==origin) throw Error("Проверьте адрес origin.");
  for(const marker of ["MERGE_HEAD","CHERRY_PICK_HEAD","REVERT_HEAD","rebase-merge","rebase-apply"]){
    if(existsSync(git(["rev-parse","--git-path",marker]))) throw Error("Завершите текущую операцию Git.");
  }
  const head=git(["rev-parse","HEAD"]);
  const index=git(["write-tree"]);
  const dir=mkdtempSync(join(tmpdir(),"space-publish-"));
  const env={...process.env,GIT_INDEX_FILE:join(dir,"index")};
  try {
    git(["read-tree",head],env);
    git(["add","-A"],env);
    const tree=git(["write-tree"],env);
    if(index!==tree && index!==git(["rev-parse","HEAD^{tree}"]))
      throw Error("Часть изменений уже подготовлена отдельно. Проверьте индекс Git.");
    const files=inspect(tree,head);
    const kinds=git(["diff","--no-renames","--name-status",head,tree]).split("\n").map(row=>row[0]);
    const action=kinds.every(k=>k==="A")?"add":kinds.every(k=>k==="D")?"remove":"update";
    return {origin,head,index,tree,files,action};
  } finally {rmSync(dir,{recursive:true,force:true});}
}

export function checkRemote({origin,head}) {
  if(git(["ls-remote","--exit-code",origin,"refs/heads/main"]).split(/\s/)[0]!==head)
    throw Error("Локальная и удалённая main различаются. Сначала синхронизируйте их вручную.");
}

export function publish(plan,message) {
  if(!message?.trim() || /[\x00-\x1f]/.test(message)) throw Error("Введите одну строку сообщения.");
  checkRemote(plan);
  const now=prepare(plan.origin);
  if(now.head!==plan.head || now.tree!==plan.tree || now.index!==plan.index)
    throw Error("Файлы или индекс изменились. Запустите публикацию заново.");
  git(["add","-A"]);
  if(git(["write-tree"])!==plan.tree) throw Error("Состав файлов изменился. Проверьте индекс.");
  execFileSync("git",["commit","-m",message.trim()],{stdio:"inherit"});
  const commit=git(["rev-parse","HEAD"]);
  if(git(["show","-s","--format=%T %P",commit])!==plan.tree+" "+plan.head)
    throw Error("Созданный коммит отличается от подтверждённого. Отправка остановлена.");
  if(git(["remote","get-url","--push","--all","origin"])!==plan.origin)
    throw Error("Адрес origin изменился. Коммит сохранён локально.");
  try {
    execFileSync("git",["push","--no-follow-tags","origin",commit+":refs/heads/main"],{stdio:"inherit"});
  } catch {
    throw Error("Коммит "+commit+" сохранён локально. Проверьте origin и повторите git push origin main.");
  }
  return commit;
}
