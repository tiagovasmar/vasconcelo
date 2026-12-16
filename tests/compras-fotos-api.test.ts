import { afterEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/admin/compras/fotos/route";
import type { PhotoReview } from "@/features/importaciones/fotos";

const mock = vi.hoisted(() => ({ admin:false, parse:vi.fn() }));
vi.mock("@anthropic-ai/sdk",()=>({default:class {messages={parse:mock.parse};}}));
vi.mock("@/server/admin",()=>({adminFromRequest:async()=>mock.admin ? {user:{}} : {status:403,code:"forbidden",message:"Acceso denegado"}}));
vi.mock("@/server/http",async(importOriginal)=>({...await importOriginal<typeof import("@/server/http")>(), rateLimited:async()=>false}));
vi.mock("@/db/client",()=>({getDb:()=>({select:()=>({from:()=>({where:async()=>[{reference:"Pedido 123456789"}]})})})}));
vi.mock("@/features/importaciones/factura-server",()=>({rememberedMap:async()=>({})}));
vi.mock("@/features/importaciones/internal-articles",()=>({listInternalArticles:async()=>[]}));
afterEach(()=>{vi.unstubAllEnvs(); mock.admin=false;mock.parse.mockReset();});

const file = new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64")],{type:"image/png"});
function request(...files:Blob[]){
  const body=new FormData();
  files.forEach(f=>body.append("photos",f,"foto.png"));
  return new Request("http://localhost/api/admin/compras/fotos",{method:"POST",body});
}
it("protege acceso, configuración, formato y límite antes de enviar fotos",async()=>{
  expect((await POST(request(file))).status).toBe(403);
  mock.admin=true;
  vi.stubEnv("ANTHROPIC_API_KEY","");
  expect((await POST(request(file))).status).toBe(503);
  vi.stubEnv("ANTHROPIC_API_KEY","ficticia");
  expect((await POST(request(new Blob(["texto"])))).status).toBe(415);
  expect((await POST(request(...Array(7).fill(file)))).status).toBe(400);
  expect(mock.parse).not.toHaveBeenCalled();
});
it("omite fotos idénticas y detecta una referencia ya cargada sin guardar nada",async()=>{
  mock.admin=true;
  vi.stubEnv("ANTHROPIC_API_KEY","ficticia");
  mock.parse.mockResolvedValue({stop_reason:"end_turn",parsed_output:{
    supplier:"Tmall",currency:"RMB",taobao:true,date:"2026-12-17",references:["123456789"],feeIncluded:false,
    warnings:[],merchandise:"1080",lines:[{name:"30th Celebration Box",original:"30周年庆典",quantity:3,unitPrice:"360",reference:"123456789",uncertain:false}]
  }});
  const res=await POST(request(file,file));
  expect(res.status).toBe(200);
  const review:PhotoReview=await res.json();
  expect(review.sum).toBe(108000);
  expect(review.duplicates).toEqual(["123456789"]);
  expect(mock.parse.mock.calls[0][0].messages[0].content).toHaveLength(2);
});
