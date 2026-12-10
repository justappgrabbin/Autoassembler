// Coordinate mapping supplied by the user, retained as a text description plus a numeric primitive.
const RATIO_DECIMALS = 3;
const formatRatio = ratio => Number(ratio.toFixed(RATIO_DECIMALS)).toString();
const isPositive = size => size.width > 0 && size.height > 0;
const isLandscape = size => size.width > size.height;
const orientLike = (screen, screenshot) => isLandscape(screen) === isLandscape(screenshot)
  ? screen : {width:screen.height,height:screen.width};

export const describeCoordinateMapping = (screenshot, reportedScreen, clip) => {
  if (!isPositive(screenshot)) return null;
  if (clip) {
    const clipX = formatRatio(clip.width / screenshot.width);
    const clipY = formatRatio(clip.height / screenshot.height);
    return `Screenshot is ${screenshot.width}x${screenshot.height} and shows the screen region at ${clip.x},${clip.y} sized ${clip.width}x${clip.height}. To tap something you see in this screenshot, multiply its x by ${clipX} and add ${clip.x}, multiply its y by ${clipY} and add ${clip.y}.`;
  }
  if (!isPositive(reportedScreen)) return null;
  const screen = orientLike(reportedScreen, screenshot);
  if (screenshot.width === screen.width && screenshot.height === screen.height)
    return `Screenshot is ${screenshot.width}x${screenshot.height} and its coordinates match the screen.`;
  const x = formatRatio(screen.width / screenshot.width);
  const y = formatRatio(screen.height / screenshot.height);
  return `Screenshot is ${screenshot.width}x${screenshot.height}. Screen coordinates are ${screen.width}x${screen.height}. To tap something you see in this screenshot, multiply its x by ${x} and y by ${y}.`;
};

// Full precision; never infer a tap when coordinates are invalid.
const validSize=s=>s && Number.isSafeInteger(s.width)&&Number.isSafeInteger(s.height)&&isPositive(s);
export function mapScreenshotPoint(point,screenshot,reportedScreen,clip) {
  if(!validSize(screenshot)||!point||!Number.isFinite(point.x)||!Number.isFinite(point.y)
    ||point.x<0||point.y<0||point.x>=screenshot.width||point.y>=screenshot.height) throw Error('Invalid screenshot point');
  if(clip && (!validSize(clip)||!Number.isSafeInteger(clip.x)||!Number.isSafeInteger(clip.y)||clip.x<0||clip.y<0)) throw Error('Invalid clip');
  if(!clip&&!validSize(reportedScreen))throw Error('Unknown screen dimensions');
  const region=clip??{...orientLike(reportedScreen,screenshot),x:0,y:0};
  if(clip&&validSize(reportedScreen)){
    // A crop's aspect ratio cannot determine device orientation. Require an explicitly current screen size.
    if(clip.x+clip.width>reportedScreen.width||clip.y+clip.height>reportedScreen.height)throw Error('Clip outside current screen');
  }
  return {x:region.x+Math.min(region.width-1,Math.floor(point.x*region.width/screenshot.width)),
    y:region.y+Math.min(region.height-1,Math.floor(point.y*region.height/screenshot.height))};
}
