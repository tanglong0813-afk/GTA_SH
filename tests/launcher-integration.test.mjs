import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const project=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const powershell=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
async function fixture(run){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'gta-sh-launcher-test-'));
  try{
    await fs.mkdir(path.join(root,'scripts'));await fs.mkdir(path.join(root,'node_modules'));
    for(const name of ['dev.ps1','launcher-policy.ps1'])await fs.copyFile(path.join(project,'scripts',name),path.join(root,'scripts',name));
    const quotedRoot=root.replaceAll("'","''");
    // Windows PowerShell 5.1 needs the BOM for literal Unicode temp paths.
    await fs.writeFile(path.join(root,'scripts','toolchain.ps1'),`\ufeff[CmdletBinding()]\nparam([switch]$LaunchBlender)\nSet-StrictMode -Version Latest\n$ErrorActionPreference = 'Stop'\nfunction Initialize-ProjectToolchain { [pscustomobject]@{Root='${quotedRoot}';Npm=Join-Path '${quotedRoot}' 'fake-npm.cmd'} }\n`,'utf8');
    await fs.writeFile(path.join(root,'fake-npm.cmd'),'@echo off\r\necho %* > launcher-args.txt\r\nexit /b 0\r\n','ascii');
    await run(root);
  }finally{
    if(!path.resolve(root).startsWith(path.join(path.resolve(os.tmpdir()),'gta-sh-launcher-test-')))throw new Error('Unexpected fixture cleanup target');
    await fs.rm(root,{recursive:true,force:true});
  }
}
async function launch(root,port){
  return await new Promise((resolve,reject)=>{
    const child=spawn(powershell,['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(root,'scripts','dev.ps1'),'-NoBrowser','-Port',String(port)],{cwd:root,windowsHide:true});
    let output='';child.stdout.on('data',chunk=>output+=chunk);child.stderr.on('data',chunk=>output+=chunk);
    child.once('error',reject);child.once('close',code=>resolve({code,output}));
  });
}
async function listening(handler,run){
  const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{await run(server.address().port);}finally{await new Promise(resolve=>server.close(resolve));}
}
test('PowerShell 5.1 reuses same-root health without invoking npm or opening a browser',()=>fixture(async root=>{
  await listening((_request,response)=>{response.setHeader('Content-Type','application/json');response.end(JSON.stringify({app:'gta-shanghai',root:root.replaceAll('\\','/'),version:'0.7.1'}));},async port=>{
    const result=await launch(root,port);assert.equal(result.code,0,result.output);assert.match(result.output,/already running/);
    await assert.rejects(fs.access(path.join(root,'launcher-args.txt')));
  });
}));
test('another checkout on the requested port fails without launching or stopping anything',()=>fixture(async root=>{
  await listening((_request,response)=>{response.setHeader('Content-Type','application/json');response.end(JSON.stringify({app:'gta-shanghai',root:path.join(root,'other')}));},async port=>{
    const result=await launch(root,port);assert.equal(result.code,1);assert.match(result.output,/occupied by another or unverified service/);assert.match(result.output,/-Port 5174/);
    await assert.rejects(fs.access(path.join(root,'launcher-args.txt')));
  });
}));
test('an old same-name package without root/process verification is not reused',()=>fixture(async root=>{
  await listening((request,response)=>{if(request.url==='/__gta_sh_health'){response.statusCode=404;response.end('missing');}else{response.setHeader('Content-Type','application/json');response.end(JSON.stringify({name:'gta-shanghai'}));}},async port=>{
    const result=await launch(root,port);assert.equal(result.code,1);assert.match(result.output,/unverified service/);
    await assert.rejects(fs.access(path.join(root,'launcher-args.txt')));
  });
}));
test('a free port reaches the configured npm with intact caller arguments and no open flag',()=>fixture(async root=>{
  let freePort;await listening((_request,response)=>response.end('reserve'),async port=>{freePort=port;});
  const result=await launch(root,freePort);assert.equal(result.code,0,result.output);
  assert.equal((await fs.readFile(path.join(root,'launcher-args.txt'),'utf8')).trim(),`run dev -- --host 127.0.0.1 --port ${freePort} --strictPort`);
}));
