import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import {z} from "zod";
import {connectDb,ObjectId} from "./db";
import {requireAuth} from "./auth";
import type {Collection} from "mongodb";

const app=express();app.use(helmet());app.use(cors({origin:process.env.CLIENT_ORIGIN||"http://localhost:3000",credentials:true}));app.use(express.json({limit:"1mb"}));app.use(rateLimit({windowMs:15*60*1000,limit:300,standardHeaders:true,legacyHeaders:false}));
type EventDoc={_id?:ObjectId;title:string;description:string;category:string;image:string;location:string;eventDate:Date;organizerId:string;organizerEmail:string;organizerName?:string;createdAt:Date;updatedAt:Date;maxParticipants?:number;participantCount?:number};
let events:Collection<EventDoc>;let joins:Collection<any>;
const schema=z.object({title:z.string().trim().min(4).max(120),description:z.string().trim().min(20).max(5000),category:z.enum(["Cleanup","Plantation","Donation","Winter Clothes Distribution","Food Distribution","Education","Animal Welfare","Other"]),image:z.string().url(),location:z.string().trim().min(3).max(200),eventDate:z.coerce.date(),maxParticipants:z.number().int().positive().max(100000).optional()});
const idParam=(v:unknown)=>{const value=Array.isArray(v)?v[0]:v;return typeof value==="string"&&ObjectId.isValid(value)?new ObjectId(value):null};
const publicEvent=(e:any)=>({...e,_id:String(e._id),eventDate:new Date(e.eventDate).toISOString()});
app.get("/health",(_req,res)=>res.json({status:"ok",service:"kindora-api"}));

const eventQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.enum([
    "All",
    "Cleanup",
    "Plantation",
    "Donation",
    "Winter Clothes Distribution",
    "Food Distribution",
    "Education",
    "Animal Welfare",
    "Other"
  ]).optional()
}).strict();

const escapeRegex = (value: string) => {
  let result = "";
  for (const character of value) {
    if ("\\^$.*+?()[]{}|".includes(character)) result += "\\";
    result += character;
  }
  return result;
};

app.get("/api/events",async(req,res)=>{
  const parsed=eventQuerySchema.safeParse(req.query);
  if(!parsed.success){
    res.status(400).json({message:parsed.error.issues[0]?.message||"Invalid event query"});
    return;
  }
  const q=parsed.data.q||"";
  const category=parsed.data.category||"All";
  const filter:any={eventDate:{$gt:new Date()}};
  if(category!=="All")filter.category=category;
  if(q){
    const safeQuery=escapeRegex(q);
    filter.$or=[
      {title:{$regex:safeQuery,$options:"i"}},
      {location:{$regex:safeQuery,$options:"i"}}
    ];
  }
  const docs=await events.find(filter).sort({eventDate:1}).limit(100).toArray();
  res.json({events:docs.map(publicEvent)});
});

app.get("/api/events/recent",async(_req,res)=>{const docs=await events.find({eventDate:{$gt:new Date()}}).sort({eventDate:1,createdAt:-1}).limit(6).toArray();res.json({events:docs.map(publicEvent)})});
app.get("/api/events/mine",requireAuth,async(req,res)=>{const docs=await events.find({organizerId:req.user!.id}).sort({eventDate:1}).toArray();res.json({events:docs.map(publicEvent)})});
app.get("/api/events/:id",async(req,res)=>{const id=idParam(req.params.id);if(!id){res.status(400).json({message:"Invalid event ID"});return}const event=await events.findOne({_id:id});if(!event){res.status(404).json({message:"Event not found"});return}res.json({event:publicEvent(event)})});
app.post("/api/events",requireAuth,async(req,res)=>{const parsed=schema.safeParse({...req.body,maxParticipants:req.body.maxParticipants?Number(req.body.maxParticipants):undefined});if(!parsed.success){res.status(400).json({message:parsed.error.issues[0]?.message||"Invalid event data"});return}if(parsed.data.eventDate<=new Date()){res.status(400).json({message:"Event date must be in the future"});return}const doc:EventDoc={...parsed.data,organizerId:req.user!.id,organizerEmail:req.user!.email,organizerName:req.user!.name,createdAt:new Date(),updatedAt:new Date(),participantCount:0};const result=await events.insertOne(doc);res.status(201).json({event:publicEvent({...doc,_id:result.insertedId})})});
app.patch("/api/events/:id",requireAuth,async(req,res)=>{const id=idParam(req.params.id);if(!id){res.status(400).json({message:"Invalid event ID"});return}const current=await events.findOne({_id:id});if(!current){res.status(404).json({message:"Event not found"});return}if(current.organizerId!==req.user!.id){res.status(403).json({message:"You can only edit your own events"});return}const merged={...current,...req.body};delete merged._id;delete merged.organizerId;delete merged.organizerEmail;delete merged.createdAt;merged.eventDate=new Date(merged.eventDate);const parsed=schema.safeParse({...merged,maxParticipants:merged.maxParticipants?Number(merged.maxParticipants):undefined});if(!parsed.success){res.status(400).json({message:parsed.error.issues[0]?.message||"Invalid event data"});return}if(parsed.data.eventDate<=new Date()){res.status(400).json({message:"Event date must be in the future"});return}await events.updateOne({_id:id,organizerId:req.user!.id},{$set:{...parsed.data,updatedAt:new Date()}});res.json({event:publicEvent(await events.findOne({_id:id}))})});
app.delete("/api/events/:id",requireAuth,async(req,res)=>{const id=idParam(req.params.id);if(!id){res.status(400).json({message:"Invalid event ID"});return}const result=await events.deleteOne({_id:id,organizerId:req.user!.id});if(!result.deletedCount){res.status(404).json({message:"Event not found or you do not own it"});return}await joins.deleteMany({eventId:id.toString()});res.json({message:"Event deleted"})});
app.post("/api/events/:id/join",requireAuth,async(req,res,next)=>{const id=idParam(req.params.id);if(!id){res.status(400).json({message:"Invalid event ID"});return}const event=await events.findOne({_id:id});if(!event||event.eventDate<=new Date()){res.status(404).json({message:"Upcoming event not found"});return}if(event.organizerId===req.user!.id){res.status(400).json({message:"Organizers cannot join their own event"});return}try{await joins.insertOne({eventId:id.toString(),userId:req.user!.id,userEmail:req.user!.email,joinedAt:new Date()})}catch(error){
  if(typeof error==="object"&&error!==null&&"code" in error&&error.code===11000){
    res.status(409).json({message:"You have already joined this event"});
    return;
  }
  next(error);
  return;
}const count=await joins.countDocuments({eventId:id.toString()});if(event.maxParticipants&&count>event.maxParticipants){await joins.deleteOne({eventId:id.toString(),userId:req.user!.id});res.status(409).json({message:"This event has reached its participant capacity"});return}await events.updateOne({_id:id},{$set:{participantCount:count}});res.status(201).json({message:"Successfully joined event",participantCount:count})});
app.get("/api/joined-events",requireAuth,async(req,res)=>{
  const records=await joins.find({userId:req.user!.id}).sort({joinedAt:-1}).toArray();
  const ids=[...new Set(records.map(x=>idParam(x.eventId)).filter(Boolean).map(id=>id!.toString()))].map(id=>new ObjectId(id));
  const docs=await events.find({_id:{$in:ids},eventDate:{$gt:new Date()}}).sort({eventDate:1}).toArray();
  res.json({events:docs.map(publicEvent)});
});
app.delete("/api/events/:id/leave",requireAuth,async(req,res)=>{
  const id=idParam(req.params.id);
  if(!id){
    res.status(400).json({message:"Invalid event ID"});
    return;
  }
  const event=await events.findOne({_id:id});
  if(!event){
    res.status(404).json({message:"Event not found"});
    return;
  }
  const result=await joins.deleteOne({eventId:id.toString(),userId:req.user!.id});
  if(!result.deletedCount){
    res.status(404).json({message:"You have not joined this event"});
    return;
  }
  const count=await joins.countDocuments({eventId:id.toString()});
  await events.updateOne({_id:id},{$set:{participantCount:count}});
  res.json({message:"You left this event",participantCount:count});
});
app.get("/api/users/me",requireAuth,async(req,res)=>res.json({user:{id:req.user!.id,email:req.user!.email,name:req.user!.name}}));
app.patch("/api/users/me",requireAuth,async(req,res)=>{res.status(400).json({message:"Update your profile through the BetterAuth client profile form."})});
app.get("/api/stats",async(_req,res)=>{const [eventCount,participantCount]=await Promise.all([events.countDocuments({eventDate:{$gt:new Date()}}),joins.countDocuments({})]);res.json({upcomingEvents:eventCount,participations:participantCount})});
app.use((err:any,_req:any,res:any,_next:any)=>{console.error(err);res.status(500).json({message:"Internal server error"})});
const port=Number(process.env.PORT||4000);
connectDb().then(async db=>{events=db.collection<EventDoc>("events");joins=db.collection("eventJoins");await joins.createIndex({eventId:1,userId:1},{unique:true});await joins.createIndex({userId:1,joinedAt:-1});await events.createIndex({eventDate:1});app.listen(port,()=>console.log(`Kindora API listening on ${port}`))}).catch(err=>{console.error("Database connection failed",err);process.exit(1)});
