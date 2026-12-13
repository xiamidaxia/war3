// Signed depth is interpolated on exactly the same triangles as the terrain.
// The water remains translucent over fords, even on maps with several levels.
export const river = /* glsl */ `
  vec2 drift=vec2(.036,.017)*breeze;
  vec4 layer=texture2D(grain,p*vec2(.21,.38)-drift*.39);
  vec4 ripple=texture2D(grain,p.yx*vec2(.64,.26)+drift*.61);
  vec2 slope=(layer.rg-.5)+.54*(ripple.gr-.5);
  vec3 n=normalize(vec3(slope*vec2(.29,.39)*nearDetail,1.));
  vec3 eye=normalize(cameraPosition-sceneryPosition);
  float depth=max(0.,riverDepth);
  float pool=smoothstep(.11,1.05,depth);
  float edge=smoothstep(.0,.13,depth);
  float fresnel=pow(1.-clamp(dot(n,eye),0.,1.),3.);
  float light=texture2D(grain,p*.045+drift*.06).b;
  vec3 tint=mix(vec3(.118,.665,.70),vec3(.027,.205,.37),sqrt(pool));
  if(winter) tint=mix(vec3(.26,.59,.78),vec3(.05,.17,.32),sqrt(pool));
  tint*=.77+.42*light+.19*layer.b;
  tint*=mix(vec3(1.),vec3(.52,.66,.87),moon);
  vec3 sky=mix(vec3(.68,.90,.99),vec3(.29,.56,.85),moon);
  c=mix(tint,sky,min(.74,.08+fresnel*2.3));
  c+=.065*(layer.a-.5)+.044*(ripple.a-.5);
  c+=sky*.14*(slope.y-slope.x*.35)*nearDetail;
  // Moving bands of refracted light on the shallows.
  vec2 lens=p*vec2(.23,.32)+slope*.034;
  float focus=texture2D(grain,lens+drift*.33).a+texture2D(grain,lens.yx-drift*.4).a;
  float lace=1.-smoothstep(.0,.095,abs(focus-1.02));
  c+=vec3(.135,.23,.18)*lace*lace*(1.-pool)*(.35+.65*light)*nearDetail;
  // Rough and smooth lobes of the sun or moon reflected in the water.
  vec3 halfVec=normalize(eye+normalize(vec3(.24,.64,.79)));
  float alignment=clamp(dot(halfVec,n),0.,1.);
  float glint=.13*pow(alignment,48.)+.83*pow(alignment,1550.);
  c+=mix(vec3(1.,.95,.76),vec3(.67,.89,1.),moon)*glint*nearDetail*(.44+.39*ripple.b);
  float rock=texture2D(surroundings,mapCoord+slope*.12/worldSize).b;
  c*=1.-.52*rock;
  c+=fire*vec3(.61,.28,.06);
  // Break the shoreline up with small advancing crests at local water level.
  float crest=depth+.053*layer.a+.026*sin(p.y*3.+p.x*2.-breeze*1.7);
  float fringe=1.-smoothstep(.006,.047,abs(crest-.074));
  float rim=1.-smoothstep(.01,.12,abs(rock-.36+.17*slope.x));
  float froth=max(fringe*.8,rim*.55)*smoothstep(.23,.64,ripple.a)*nearDetail;
  c=mix(c,vec3(.84,.98,1.),froth*.78);
  gl_FragColor.a=mix(.06,.59,edge)+.38*pool+.22*froth;
  gl_FragColor.a=clamp(gl_FragColor.a,0.,.99);
`
