/* SkanNest · OpenCV worker (2.0)
   OpenCV.js builds functions from strings (eval), which the page's CSP forbids on purpose.
   A worker loaded from its own file runs under its own policy, so OpenCV lives here —
   and edge detection no longer blocks the camera on the main thread. */
var READY = false;
function loadLib(){
  var urls = ["./vendor/opencv.js",
              "https://cdn.jsdelivr.net/npm/@techstark/opencv-js@4.10.0-release.1/dist/opencv.js",
              "https://docs.opencv.org/4.10.0/opencv.js"];
  for (var i = 0; i < urls.length; i++) {
    try { importScripts(urls[i]); return true; } catch (e) {}
  }
  return false;
}
function waitReady(cb){
  var t0 = Date.now();
  (function poll(){
    if (self.cv && self.cv.Mat) { READY = true; cb(true); return; }
    if (Date.now() - t0 > 45000) { cb(false); return; }
    setTimeout(poll, 50);
  })();
}
function orderCorners(pts){
  var sum = pts.map(function(p){return p.x+p.y;}), diff = pts.map(function(p){return p.y-p.x;});
  return [ pts[sum.indexOf(Math.min.apply(null,sum))], pts[diff.indexOf(Math.min.apply(null,diff))],
           pts[sum.indexOf(Math.max.apply(null,sum))], pts[diff.indexOf(Math.max.apply(null,diff))] ];
}
function detect(img){
  var cv = self.cv, src = cv.matFromImageData(img);
  var gray = new cv.Mat(), blur = new cv.Mat(), edges = new cv.Mat(), contours = new cv.MatVector(), hier = new cv.Mat();
  var kernel = cv.Mat.ones(3,3,cv.CV_8U), result = null;
  try{
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    cv.GaussianBlur(gray, blur, new cv.Size(5,5), 0);
    cv.Canny(blur, edges, 50, 150);
    cv.dilate(edges, edges, kernel);
    cv.findContours(edges, contours, hier, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    var maxArea = 0, best = null, imgArea = img.width*img.height;
    for (var i = 0; i < contours.size(); i++){
      var cnt = contours.get(i), area = cv.contourArea(cnt);
      if (area > imgArea*0.15){
        var peri = cv.arcLength(cnt, true), approx = new cv.Mat();
        cv.approxPolyDP(cnt, approx, 0.02*peri, true);
        if (approx.rows === 4 && area > maxArea && cv.isContourConvex(approx)){ maxArea = area; if (best) best.delete(); best = approx; }
        else approx.delete();
      }
      cnt.delete();
    }
    if (best){
      result = [];
      for (var k = 0; k < 4; k++) result.push({x: best.data32S[k*2], y: best.data32S[k*2+1]});
      result = orderCorners(result); best.delete();
    }
  } finally { src.delete(); gray.delete(); blur.delete(); edges.delete(); contours.delete(); hier.delete(); kernel.delete(); }
  return result;
}
function warp(img, quad){
  var cv = self.cv, tl = quad[0], tr = quad[1], br = quad[2], bl = quad[3];
  var W = Math.max(Math.hypot(tr.x-tl.x,tr.y-tl.y), Math.hypot(br.x-bl.x,br.y-bl.y))|0;
  var H = Math.max(Math.hypot(bl.x-tl.x,bl.y-tl.y), Math.hypot(br.x-tr.x,br.y-tr.y))|0;
  if (W < 50 || H < 50) return null;
  var src = cv.matFromImageData(img), dst = new cv.Mat();
  var s = cv.matFromArray(4,1,cv.CV_32FC2,[tl.x,tl.y,tr.x,tr.y,br.x,br.y,bl.x,bl.y]);
  var d = cv.matFromArray(4,1,cv.CV_32FC2,[0,0,W,0,W,H,0,H]);
  var M = cv.getPerspectiveTransform(s, d);
  cv.warpPerspective(src, dst, M, new cv.Size(W,H), cv.INTER_LINEAR, cv.BORDER_REPLICATE);
  var out = new Uint8ClampedArray(dst.data);   // RGBA copy
  src.delete(); dst.delete(); s.delete(); d.delete(); M.delete();
  return {buf: out.buffer, w: W, h: H};
}
var ok = loadLib();
if (!ok) postMessage({type:"fail"});
else waitReady(function(r){ postMessage({type: r ? "ready" : "fail"}); });
onmessage = function(e){
  var m = e.data;
  if (!READY){ postMessage({id:m.id, err:"not ready"}); return; }
  try{
    var img = new ImageData(new Uint8ClampedArray(m.buf), m.w, m.h);
    if (m.op === "detect"){ postMessage({id:m.id, quad: detect(img)}); }
    else if (m.op === "warp"){ var r = warp(img, m.quad); if (r) postMessage({id:m.id, buf:r.buf, w:r.w, h:r.h}, [r.buf]); else postMessage({id:m.id, buf:null}); }
    else if (m.op === "eval-check"){ var f = new Function("return 1+1"); postMessage({id:m.id, v:f()}); }
  } catch(err){ postMessage({id:m.id, err:String(err && err.message || err)}); }
};
