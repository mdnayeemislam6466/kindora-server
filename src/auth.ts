import {createRemoteJWKSet,jwtVerify} from "jose";
import type {Request,Response,NextFunction} from "express";
const base=process.env.BETTER_AUTH_BASE_URL||"http://localhost:3000";
const jwks=createRemoteJWKSet(new URL(`${base}/api/auth/jwks`));
export type AuthUser={id:string;email:string;name?:string};
declare global { namespace Express { interface Request { user?:AuthUser } } }
export async function requireAuth(req:Request,res:Response,next:NextFunction){const header=req.headers.authorization;if(!header?.startsWith("Bearer ")){res.status(401).json({message:"Authentication required"});return}try{const {payload}=await jwtVerify(header.slice(7),jwks);const id=String(payload.sub||payload.userId||"");const email=String(payload.email||"");if(!id){res.status(401).json({message:"Invalid access token"});return}req.user={id,email,name:String(payload.name||"")};next()}catch{res.status(401).json({message:"Invalid or expired access token"})}}
