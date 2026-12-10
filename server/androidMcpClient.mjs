// Native android-mcp companion: explicit owner-granted token, loopback only.
import {mapScreenshotPoint} from './screenCoordinates.mjs';
const tools=new Set(['mobile_get_capabilities','mobile_get_screen_size','mobile_get_orientation','mobile_get_foreground_app','mobile_list_elements_on_screen','mobile_take_screenshot','mobile_click_on_screen_at_coordinates','mobile_swipe_on_screen','mobile_type_keys','mobile_launch_app']);
export function createAndroidMcpClient({token,endpoint='http://127.0.0.1:8765/mcp',signal}){
  const u=new URL(endpoint);if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||u.pathname!=='/mcp'||u.username||u.password||u.search||u.hash)throw Error('Only local Android MCP endpoint is permitted');
  if(typeof token!=='string'||!token.trim())throw Error('Explicit Android MCP bearer token required');
  let id=0;
  async function call(name,args={}){
    if(!tools.has(name))throw Error('Tool not permitted');
    if(signal?.aborted)throw Error('Stopped');
    const r=await fetch(u,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:++id,method:'tools/call',params:{name,arguments:{...args,device:'local-android'}}}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
    if(!r.ok)throw Error('Android MCP HTTP '+r.status);
    const data=await r.json();if(data.error||data.result?.isError||!data.result)throw Error('Android MCP tool failed');return data.result;
  }
  return {call,async tapScreenshot(point,screenshot,screen,clip){const {x,y}=mapScreenshotPoint(point,screenshot,screen,clip);return call('mobile_click_on_screen_at_coordinates',{x,y});}};
}
