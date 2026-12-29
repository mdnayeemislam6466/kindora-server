import { MongoClient, ObjectId } from "mongodb";
const uri=process.env.MONGODB_URI;if(!uri)throw new Error("MONGODB_URI is required");
export const client=new MongoClient(uri);
export async function connectDb(){await client.connect();return client.db(process.env.MONGODB_DB||"kindora")}
export {ObjectId};
