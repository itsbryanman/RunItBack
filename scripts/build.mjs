import { cp,mkdir,rm } from "node:fs/promises";
import { resolve } from "node:path";
const out=resolve("dist");await rm(out,{recursive:true,force:true});await mkdir(out,{recursive:true});for(const name of ["public","shared","server","fixtures","scripts"]){await cp(resolve(name),resolve(out,name),{recursive:true});}for(const name of ["package.json","package-lock.json","README.md","Dockerfile","docker-compose.yml"]){await cp(resolve(name),resolve(out,name));}console.log(`Built deployment package at ${out}`);
