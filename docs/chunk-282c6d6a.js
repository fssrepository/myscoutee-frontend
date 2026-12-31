import{A as vt,dn as F,b4 as u,k as tt,d8 as et,cw as P,cr as v,cd as G,ab as kt,bO as k,b3 as x,aa as C,aT as xt,bv as Mt,h as yt,a9 as Z,F as z,ah as j,j as Tt,z as M,aH as V,aZ as Ct,a1 as St,l as p,_ as S,cW as _,X as c,aX as b,bm as L,d9 as W,aG as X,aF as it,w as at,au as I,dg as w,ad as It,cT as st,bg as wt,ay as g,cf as rt,aM as Rt,o as R,cp as nt,cR as $,bi as H,be as Nt,bj as N,aS as D,bb as lt,b as Pt,dl as q,d3 as U,cI as Ot,cH as O,bJ as Et,c5 as E,bk as At,b5 as B,L as y,bZ as Vt,d4 as T,U as ot}from"./main-dcb9570d.js";import{a$ as Dt,I as Ut,fK as Bt,eb as dt,aq as Ft,da as zt,ak as Lt,fd as Wt,f0 as Xt,e0 as $t,c0 as Ht,cY as Kt,e_ as Gt,ar as Zt,eD as jt,eW as qt,fi as Yt,a1 as Qt,c6 as Y,an as Jt,ej as te,bR as ht,fC as ct,dC as ut}from"./chunk-bf63f42b.js";import{aG as ee,aB as ie,ah as ae}from"./chunk-aff4617b.js";import{t as se}from"./chunk-e133373e.js";import{c as re,x as ne,p as le,l as oe}from"./chunk-252606ee.js";import"./chunk-7aeea70f.js";var n=(function(s){return s[s.START=1]="START",s[s.END=2]="END",s})(n||{}),A=(function(s){return s[s.ACTIVE=0]="ACTIVE",s[s.INACTIVE=1]="INACTIVE",s})(A||{}),Q=new W("_MatSlider"),mt=new W("_MatSliderThumb"),_t=new W("_MatSliderRangeThumb"),pt=new W("_MatSliderVisualThumb"),de=(()=>{class s{_cdr=u(z);_ngZone=u(Z);_slider=u(Q);_renderer=u(rt);_listenerCleanups;discrete=!1;thumbPosition;valueIndicatorText;_ripple;_knob;_valueIndicatorContainer;_sliderInput;_sliderInputEl;_hoverRippleRef;_focusRippleRef;_activeRippleRef;_isHovered=!1;_isActive=!1;_isValueIndicatorVisible=!1;_hostElement=u(j).nativeElement;_platform=u(Y);ngAfterViewInit(){let t=this._slider._getInput(this.thumbPosition);t&&(this._ripple.radius=24,this._sliderInput=t,this._sliderInputEl=this._sliderInput._hostElement,this._ngZone.runOutsideAngular(()=>{let e=this._sliderInputEl,i=this._renderer;this._listenerCleanups=[i.listen(e,"pointermove",this._onPointerMove),i.listen(e,"pointerdown",this._onDragStart),i.listen(e,"pointerup",this._onDragEnd),i.listen(e,"pointerleave",this._onMouseLeave),i.listen(e,"focus",this._onFocus),i.listen(e,"blur",this._onBlur)]}))}ngOnDestroy(){this._listenerCleanups?.forEach(t=>t())}_onPointerMove=t=>{if(this._sliderInput._isFocused)return;let e=this._hostElement.getBoundingClientRect(),i=this._slider._isCursorOnSliderThumb(t,e);this._isHovered=i,i?this._showHoverRipple():this._hideRipple(this._hoverRippleRef)};_onMouseLeave=()=>{this._isHovered=!1,this._hideRipple(this._hoverRippleRef)};_onFocus=()=>{this._hideRipple(this._hoverRippleRef),this._showFocusRipple(),this._hostElement.classList.add("mdc-slider__thumb--focused")};_onBlur=()=>{this._isActive||this._hideRipple(this._focusRippleRef),this._isHovered&&this._showHoverRipple(),this._hostElement.classList.remove("mdc-slider__thumb--focused")};_onDragStart=t=>{t.button===0&&(this._isActive=!0,this._showActiveRipple())};_onDragEnd=()=>{this._isActive=!1,this._hideRipple(this._activeRippleRef),this._sliderInput._isFocused||this._hideRipple(this._focusRippleRef),this._platform.SAFARI&&this._showHoverRipple()};_showHoverRipple(){this._isShowingRipple(this._hoverRippleRef)||(this._hoverRippleRef=this._showRipple({enterDuration:0,exitDuration:0}),this._hoverRippleRef?.element.classList.add("mat-mdc-slider-hover-ripple"))}_showFocusRipple(){this._isShowingRipple(this._focusRippleRef)||(this._focusRippleRef=this._showRipple({enterDuration:0,exitDuration:0},!0),this._focusRippleRef?.element.classList.add("mat-mdc-slider-focus-ripple"))}_showActiveRipple(){this._isShowingRipple(this._activeRippleRef)||(this._activeRippleRef=this._showRipple({enterDuration:225,exitDuration:400}),this._activeRippleRef?.element.classList.add("mat-mdc-slider-active-ripple"))}_isShowingRipple(t){return t?.state===ct.FADING_IN||t?.state===ct.VISIBLE}_showRipple(t,e){if(!this._slider.disabled&&(this._showValueIndicator(),this._slider._isRange&&this._slider._getThumb(this.thumbPosition===n.START?n.END:n.START)._showValueIndicator(),!(this._slider._globalRippleOptions?.disabled&&!e)))return this._ripple.launch({animation:this._slider._noopAnimations?{enterDuration:0,exitDuration:0}:t,centered:!0,persistent:!0})}_hideRipple(t){if(t?.fadeOut(),this._isShowingAnyRipple())return;this._slider._isRange||this._hideValueIndicator();let e=this._getSibling();e._isShowingAnyRipple()||(this._hideValueIndicator(),e._hideValueIndicator())}_showValueIndicator(){this._hostElement.classList.add("mdc-slider__thumb--with-indicator")}_hideValueIndicator(){this._hostElement.classList.remove("mdc-slider__thumb--with-indicator")}_getSibling(){return this._slider._getThumb(this.thumbPosition===n.START?n.END:n.START)}_getValueIndicatorContainer(){return this._valueIndicatorContainer?.nativeElement}_getKnob(){return this._knob.nativeElement}_isShowingAnyRipple(){return this._isShowingRipple(this._hoverRippleRef)||this._isShowingRipple(this._focusRippleRef)||this._isShowingRipple(this._activeRippleRef)}static \u0275fac=function(t){return new(t||s)};static \u0275cmp=(function(){let t=["knob"],e=["valueIndicatorContainer"];function i(o,d){if(o&1&&(p(0,"div",2,1)(2,"div",5)(3,"span",6),N(4),_()()()),o&2){let h=g();c(4),D(h.valueIndicatorText)}}return G({type:s,selectors:[["mat-slider-visual-thumb"]],viewQuery:function(o,d){if(o&1&&at(ut,5)(t,5)(e,5),o&2){let h;I(h=w())&&(d._ripple=h.first),I(h=w())&&(d._knob=h.first),I(h=w())&&(d._valueIndicatorContainer=h.first)}},hostAttrs:[1,"mdc-slider__thumb","mat-mdc-slider-visual-thumb"],inputs:{discrete:"discrete",thumbPosition:"thumbPosition",valueIndicatorText:"valueIndicatorText"},features:[L([{provide:pt,useExisting:s}])],decls:4,vars:2,consts:[["knob",""],["valueIndicatorContainer",""],[1,"mdc-slider__value-indicator-container"],[1,"mdc-slider__thumb-knob"],["matRipple","",1,"mat-focus-indicator",3,"matRippleDisabled"],[1,"mdc-slider__value-indicator"],[1,"mdc-slider__value-indicator-text"]],template:function(o,d){o&1&&(k(0,i,5,1,"div",2),S(1,"div",3,0)(3,"div",4)),o&2&&(x(d.discrete?0:-1),c(3),b("matRippleDisabled",!0))},dependencies:[ut],styles:[`.mat-mdc-slider-visual-thumb .mat-ripple {
  height: 100%;
  width: 100%;
}

.mat-mdc-slider .mdc-slider__tick-marks {
  justify-content: start;
}
.mat-mdc-slider .mdc-slider__tick-marks .mdc-slider__tick-mark--active,
.mat-mdc-slider .mdc-slider__tick-marks .mdc-slider__tick-mark--inactive {
  position: absolute;
  left: 2px;
}
`],encapsulation:2})})()}return s})(),he=(()=>{class s{_ngZone=u(Z);_cdr=u(z);_elementRef=u(j);_dir=u(qt,{optional:!0});_globalRippleOptions=u(Yt,{optional:!0});_trackActive;_thumbs;_input;_inputs;get disabled(){return this._disabled}set disabled(t){this._disabled=t;let e=this._getInput(n.END),i=this._getInput(n.START);e&&(e.disabled=this._disabled),i&&(i.disabled=this._disabled)}_disabled=!1;get discrete(){return this._discrete}set discrete(t){this._discrete=t,this._updateValueIndicatorUIs()}_discrete=!1;get showTickMarks(){return this._showTickMarks}set showTickMarks(t){this._showTickMarks=t,this._hasViewInitialized&&(this._updateTickMarkUI(),this._updateTickMarkTrackUI())}_showTickMarks=!1;get min(){return this._min}set min(t){let e=t==null||isNaN(t)?this._min:t;this._min!==e&&this._updateMin(e)}_min=0;color;disableRipple=!1;_updateMin(t){let e=this._min;this._min=t,this._isRange?this._updateMinRange({old:e,new:t}):this._updateMinNonRange(t),this._onMinMaxOrStepChange()}_updateMinRange(t){let e=this._getInput(n.END),i=this._getInput(n.START),o=e.value,d=i.value;i.min=t.new,e.min=Math.max(t.new,i.value),i.max=Math.min(e.max,e.value),i._updateWidthInactive(),e._updateWidthInactive(),t.new<t.old?this._onTranslateXChangeBySideEffect(e,i):this._onTranslateXChangeBySideEffect(i,e),o!==e.value&&this._onValueChange(e),d!==i.value&&this._onValueChange(i)}_updateMinNonRange(t){let e=this._getInput(n.END);if(e){let i=e.value;e.min=t,e._updateThumbUIByValue(),this._updateTrackUI(e),i!==e.value&&this._onValueChange(e)}}get max(){return this._max}set max(t){let e=t==null||isNaN(t)?this._max:t;this._max!==e&&this._updateMax(e)}_max=100;_updateMax(t){let e=this._max;this._max=t,this._isRange?this._updateMaxRange({old:e,new:t}):this._updateMaxNonRange(t),this._onMinMaxOrStepChange()}_updateMaxRange(t){let e=this._getInput(n.END),i=this._getInput(n.START),o=e.value,d=i.value;e.max=t.new,i.max=Math.min(t.new,e.value),e.min=i.value,e._updateWidthInactive(),i._updateWidthInactive(),t.new>t.old?this._onTranslateXChangeBySideEffect(i,e):this._onTranslateXChangeBySideEffect(e,i),o!==e.value&&this._onValueChange(e),d!==i.value&&this._onValueChange(i)}_updateMaxNonRange(t){let e=this._getInput(n.END);if(e){let i=e.value;e.max=t,e._updateThumbUIByValue(),this._updateTrackUI(e),i!==e.value&&this._onValueChange(e)}}get step(){return this._step}set step(t){let e=isNaN(t)?this._step:t;this._step!==e&&this._updateStep(e)}_step=1;_updateStep(t){this._step=t,this._isRange?this._updateStepRange():this._updateStepNonRange(),this._onMinMaxOrStepChange()}_updateStepRange(){let t=this._getInput(n.END),e=this._getInput(n.START),i=t.value,o=e.value,d=e.value;t.min=this._min,e.max=this._max,t.step=this._step,e.step=this._step,this._platform.SAFARI&&(t.value=t.value,e.value=e.value),t.min=Math.max(this._min,e.value),e.max=Math.min(this._max,t.value),e._updateWidthInactive(),t._updateWidthInactive(),t.value<d?this._onTranslateXChangeBySideEffect(e,t):this._onTranslateXChangeBySideEffect(t,e),i!==t.value&&this._onValueChange(t),o!==e.value&&this._onValueChange(e)}_updateStepNonRange(){let t=this._getInput(n.END);if(t){let e=t.value;t.step=this._step,this._platform.SAFARI&&(t.value=t.value),t._updateThumbUIByValue(),e!==t.value&&this._onValueChange(t)}}displayWith=t=>`${t}`;_tickMarks;_noopAnimations=Qt();_resizeObserver=null;_cachedWidth;_cachedLeft;_rippleRadius=24;startValueIndicatorText="";endValueIndicatorText="";_endThumbTransform;_startThumbTransform;_isRange=!1;_isRtl=et(()=>this._dir?.valueSignal()==="rtl");_hasViewInitialized=!1;_tickMarkTrackWidth=0;_hasAnimation=!1;_resizeTimer=null;_platform=u(Y);constructor(){u(Jt).load(te);let t=this._isRtl();Tt(()=>{let e=this._isRtl();e!==t&&(t=e,this._isRange?this._onDirChangeRange():this._onDirChangeNonRange(),this._updateTickMarkUI())})}_knobRadius=8;_inputPadding;ngAfterViewInit(){this._platform.isBrowser&&this._updateDimensions();let t=this._getInput(n.END),e=this._getInput(n.START);this._isRange=!!t&&!!e,this._cdr.detectChanges();let i=this._getThumb(n.END);this._rippleRadius=i._ripple.radius,this._inputPadding=this._rippleRadius-this._knobRadius,this._isRange?this._initUIRange(t,e):this._initUINonRange(t),this._updateTrackUI(t),this._updateTickMarkUI(),this._updateTickMarkTrackUI(),this._observeHostResize(),this._cdr.detectChanges()}_initUINonRange(t){t.initProps(),t.initUI(),this._updateValueIndicatorUI(t),this._hasViewInitialized=!0,t._updateThumbUIByValue()}_initUIRange(t,e){t.initProps(),t.initUI(),e.initProps(),e.initUI(),t._updateMinMax(),e._updateMinMax(),t._updateStaticStyles(),e._updateStaticStyles(),this._updateValueIndicatorUIs(),this._hasViewInitialized=!0,t._updateThumbUIByValue(),e._updateThumbUIByValue()}ngOnDestroy(){this._resizeObserver?.disconnect(),this._resizeObserver=null}_onDirChangeRange(){let t=this._getInput(n.END),e=this._getInput(n.START);t._setIsLeftThumb(),e._setIsLeftThumb(),t.translateX=t._calcTranslateXByValue(),e.translateX=e._calcTranslateXByValue(),t._updateStaticStyles(),e._updateStaticStyles(),t._updateWidthInactive(),e._updateWidthInactive(),t._updateThumbUIByValue(),e._updateThumbUIByValue()}_onDirChangeNonRange(){this._getInput(n.END)._updateThumbUIByValue()}_observeHostResize(){typeof ResizeObserver>"u"||!ResizeObserver||this._ngZone.runOutsideAngular(()=>{this._resizeObserver=new ResizeObserver(()=>{this._isActive()||(this._resizeTimer&&clearTimeout(this._resizeTimer),this._onResize())}),this._resizeObserver.observe(this._elementRef.nativeElement)})}_isActive(){return this._getThumb(n.START)._isActive||this._getThumb(n.END)._isActive}_getValue(t=n.END){let e=this._getInput(t);return e?e.value:this.min}_skipUpdate(){return!!(this._getInput(n.START)?._skipUIUpdate||this._getInput(n.END)?._skipUIUpdate)}_updateDimensions(){this._cachedWidth=this._elementRef.nativeElement.offsetWidth,this._cachedLeft=this._elementRef.nativeElement.getBoundingClientRect().left}_setTrackActiveStyles(t){let e=this._trackActive.nativeElement.style;e.left=t.left,e.right=t.right,e.transformOrigin=t.transformOrigin,e.transform=t.transform}_calcTickMarkTransform(t){let e=t*(this._tickMarkTrackWidth/(this._tickMarks.length-1));return`translateX(${this._isRtl()?this._cachedWidth-6-e:e}px)`}_onTranslateXChange(t){this._hasViewInitialized&&(this._updateThumbUI(t),this._updateTrackUI(t),this._updateOverlappingThumbUI(t))}_onTranslateXChangeBySideEffect(t,e){this._hasViewInitialized&&(t._updateThumbUIByValue(),e._updateThumbUIByValue())}_onValueChange(t){this._hasViewInitialized&&(this._updateValueIndicatorUI(t),this._updateTickMarkUI(),this._cdr.detectChanges())}_onMinMaxOrStepChange(){this._hasViewInitialized&&(this._updateTickMarkUI(),this._updateTickMarkTrackUI(),this._cdr.markForCheck())}_onResize(){if(this._hasViewInitialized){if(this._updateDimensions(),this._isRange){let t=this._getInput(n.END),e=this._getInput(n.START);t._updateThumbUIByValue(),e._updateThumbUIByValue(),t._updateStaticStyles(),e._updateStaticStyles(),t._updateMinMax(),e._updateMinMax(),t._updateWidthInactive(),e._updateWidthInactive()}else{let t=this._getInput(n.END);t&&t._updateThumbUIByValue()}this._updateTickMarkUI(),this._updateTickMarkTrackUI(),this._cdr.detectChanges()}}_thumbsOverlap=!1;_areThumbsOverlapping(){let t=this._getInput(n.START),e=this._getInput(n.END);return!t||!e?!1:e.translateX-t.translateX<20}_updateOverlappingThumbClassNames(t){let e=t.getSibling(),i=this._getThumb(t.thumbPosition);this._getThumb(e.thumbPosition)._hostElement.classList.remove("mdc-slider__thumb--top"),i._hostElement.classList.toggle("mdc-slider__thumb--top",this._thumbsOverlap)}_updateOverlappingThumbUI(t){!this._isRange||this._skipUpdate()||this._thumbsOverlap!==this._areThumbsOverlapping()&&(this._thumbsOverlap=!this._thumbsOverlap,this._updateOverlappingThumbClassNames(t))}_updateThumbUI(t){if(this._skipUpdate())return;let e=this._getThumb(t.thumbPosition===n.END?n.END:n.START);e._hostElement.style.transform=`translateX(${t.translateX}px)`}_updateValueIndicatorUI(t){if(this._skipUpdate())return;let e=this.displayWith(t.value);if(this._hasViewInitialized?t._valuetext.set(e):t._hostElement.setAttribute("aria-valuetext",e),this.discrete){t.thumbPosition===n.START?this.startValueIndicatorText=e:this.endValueIndicatorText=e;let i=this._getThumb(t.thumbPosition);e.length<3?i._hostElement.classList.add("mdc-slider__thumb--short-value"):i._hostElement.classList.remove("mdc-slider__thumb--short-value")}}_updateValueIndicatorUIs(){let t=this._getInput(n.END),e=this._getInput(n.START);t&&this._updateValueIndicatorUI(t),e&&this._updateValueIndicatorUI(e)}_updateTickMarkTrackUI(){if(!this.showTickMarks||this._skipUpdate())return;let t=this._step&&this._step>0?this._step:1,e=(Math.floor(this.max/t)*t-this.min)/(this.max-this.min);this._tickMarkTrackWidth=(this._cachedWidth-6)*e}_updateTrackUI(t){this._skipUpdate()||(this._isRange?this._updateTrackUIRange(t):this._updateTrackUINonRange(t))}_updateTrackUIRange(t){let e=t.getSibling();if(!e||!this._cachedWidth)return;let i=Math.abs(e.translateX-t.translateX)/this._cachedWidth;t._isLeftThumb&&this._cachedWidth?this._setTrackActiveStyles({left:"auto",right:`${this._cachedWidth-e.translateX}px`,transformOrigin:"right",transform:`scaleX(${i})`}):this._setTrackActiveStyles({left:`${e.translateX}px`,right:"auto",transformOrigin:"left",transform:`scaleX(${i})`})}_updateTrackUINonRange(t){this._isRtl()?this._setTrackActiveStyles({left:"auto",right:"0px",transformOrigin:"right",transform:`scaleX(${1-t.fillPercentage})`}):this._setTrackActiveStyles({left:"0px",right:"auto",transformOrigin:"left",transform:`scaleX(${t.fillPercentage})`})}_updateTickMarkUI(){if(!this.showTickMarks||this.step===void 0||this.min===void 0||this.max===void 0)return;let t=this.step>0?this.step:1;this._isRange?this._updateTickMarkUIRange(t):this._updateTickMarkUINonRange(t)}_updateTickMarkUINonRange(t){let e=this._getValue(),i=Math.max(Math.round((e-this.min)/t),0)+1,o=Math.max(Math.round((this.max-e)/t),0)-1;this._isRtl()?i++:o++,this._tickMarks=Array(i).fill(A.ACTIVE).concat(Array(o).fill(A.INACTIVE))}_updateTickMarkUIRange(t){let e=this._getValue(),i=this._getValue(n.START),o=Math.max(Math.round((i-this.min)/t),0),d=Math.max(Math.round((e-i)/t)+1,0),h=Math.max(Math.round((this.max-e)/t),0);this._tickMarks=Array(o).fill(A.INACTIVE).concat(Array(d).fill(A.ACTIVE),Array(h).fill(A.INACTIVE))}_getInput(t){if(t===n.END&&this._input)return this._input;if(this._inputs?.length)return t===n.START?this._inputs.first:this._inputs.last}_getThumb(t){return t===n.END?this._thumbs?.last:this._thumbs?.first}_setTransition(t){this._hasAnimation=!this._platform.IOS&&t&&!this._noopAnimations,this._elementRef.nativeElement.classList.toggle("mat-mdc-slider-with-animation",this._hasAnimation)}_isCursorOnSliderThumb(t,e){let i=e.width/2,o=e.x+i,d=e.y+i,h=t.clientX-o,r=t.clientY-d;return Math.pow(h,2)+Math.pow(r,2)<Math.pow(i,2)}static \u0275fac=function(t){return new(t||s)};static \u0275cmp=(function(){let t=["trackActive"],e=["*"];function i(r,l){if(r&1&&S(0,"div"),r&2){let m=l.$implicit,f=l.$index,K=g(3);X(m===0?"mdc-slider__tick-mark--active":"mdc-slider__tick-mark--inactive"),Pt("transform",K._calcTickMarkTransform(f))}}function o(r,l){if(r&1&&$(0,i,1,4,"div",8,Nt),r&2){let m=g(2);H(m._tickMarks)}}function d(r,l){if(r&1&&(p(0,"div",6,1),k(2,o,2,0),_()),r&2){let m=g();c(2),x(m._cachedWidth?2:-1)}}function h(r,l){if(r&1&&S(0,"mat-slider-visual-thumb",7),r&2){let m=g();b("discrete",m.discrete)("thumbPosition",1)("valueIndicatorText",m.startValueIndicatorText)}}return G({type:s,selectors:[["mat-slider"]],contentQueries:function(r,l,m){if(r&1&&It(m,mt,5)(m,_t,4),r&2){let f;I(f=w())&&(l._input=f.first),I(f=w())&&(l._inputs=f)}},viewQuery:function(r,l){if(r&1&&at(t,5)(pt,5),r&2){let m;I(m=w())&&(l._trackActive=m.first),I(m=w())&&(l._thumbs=m)}},hostAttrs:[1,"mat-mdc-slider","mdc-slider"],hostVars:12,hostBindings:function(r,l){r&2&&(X("mat-"+(l.color||"primary")),it("mdc-slider--range",l._isRange)("mdc-slider--disabled",l.disabled)("mdc-slider--discrete",l.discrete)("mdc-slider--tick-marks",l.showTickMarks)("_mat-animation-noopable",l._noopAnimations))},inputs:{disabled:[2,"disabled","disabled",V],discrete:[2,"discrete","discrete",V],showTickMarks:[2,"showTickMarks","showTickMarks",V],min:[2,"min","min",M],color:"color",disableRipple:[2,"disableRipple","disableRipple",V],max:[2,"max","max",M],step:[2,"step","step",M],displayWith:"displayWith"},exportAs:["matSlider"],features:[L([{provide:Q,useExisting:s}])],ngContentSelectors:e,decls:9,vars:5,consts:[["trackActive",""],["tickMarkContainer",""],[1,"mdc-slider__track"],[1,"mdc-slider__track--inactive"],[1,"mdc-slider__track--active"],[1,"mdc-slider__track--active_fill"],[1,"mdc-slider__tick-marks"],[3,"discrete","thumbPosition","valueIndicatorText"],[3,"class","transform"]],template:function(r,l){r&1&&(Ct(),St(0),p(1,"div",2),S(2,"div",3),p(3,"div",4),S(4,"div",5,0),_(),k(6,d,3,1,"div",6),_(),k(7,h,1,3,"mat-slider-visual-thumb",7),S(8,"mat-slider-visual-thumb",7)),r&2&&(c(6),x(l.showTickMarks?6:-1),c(),x(l._isRange?7:-1),c(),b("discrete",l.discrete)("thumbPosition",2)("valueIndicatorText",l.endValueIndicatorText))},dependencies:[de],styles:[`.mdc-slider__track {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  width: 100%;
  pointer-events: none;
  height: var(--%NS%mat-slider-inactive-track-height, 4px);
}

.mdc-slider__track--active,
.mdc-slider__track--inactive {
  display: flex;
  height: 100%;
  position: absolute;
  width: 100%;
}

.mdc-slider__track--active {
  overflow: hidden;
  border-radius: var(--%NS%mat-slider-active-track-shape, var(--%NS%mat-sys-corner-full));
  height: var(--%NS%mat-slider-active-track-height, 4px);
  top: calc((var(--%NS%mat-slider-inactive-track-height, 4px) - var(--%NS%mat-slider-active-track-height, 4px)) / 2);
}

.mdc-slider__track--active_fill {
  border-top-style: solid;
  box-sizing: border-box;
  height: 100%;
  width: 100%;
  position: relative;
  transform-origin: left;
  transition: transform 80ms ease;
  border-color: var(--%NS%mat-slider-active-track-color, var(--%NS%mat-sys-primary));
  border-top-width: var(--%NS%mat-slider-active-track-height, 4px);
}
.mdc-slider--disabled .mdc-slider__track--active_fill {
  border-color: var(--%NS%mat-slider-disabled-active-track-color, var(--%NS%mat-sys-on-surface));
}
[dir=rtl] .mdc-slider__track--active_fill {
  -webkit-transform-origin: right;
  transform-origin: right;
}

.mdc-slider__track--inactive {
  left: 0;
  top: 0;
  opacity: 0.24;
  background-color: var(--%NS%mat-slider-inactive-track-color, var(--%NS%mat-sys-surface-variant));
  height: var(--%NS%mat-slider-inactive-track-height, 4px);
  border-radius: var(--%NS%mat-slider-inactive-track-shape, var(--%NS%mat-sys-corner-full));
}
.mdc-slider--disabled .mdc-slider__track--inactive {
  background-color: var(--%NS%mat-slider-disabled-inactive-track-color, var(--%NS%mat-sys-on-surface));
  opacity: 0.24;
}
.mdc-slider__track--%NS%inactive::before {
  position: absolute;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  top: 0;
  left: 0;
  border: 1px solid transparent;
  border-radius: inherit;
  content: "";
  pointer-events: none;
}
@media (forced-colors: active) {
  .mdc-slider__track--%NS%inactive::before {
    border-color: CanvasText;
  }
}

.mdc-slider__value-indicator-container {
  bottom: 44px;
  left: 50%;
  pointer-events: none;
  position: absolute;
  transform: var(--%NS%mat-slider-value-indicator-container-transform, translateX(-50%) rotate(-45deg));
}
.mdc-slider__thumb--with-indicator .mdc-slider__value-indicator-container {
  pointer-events: auto;
}

.mdc-slider__value-indicator {
  display: flex;
  align-items: center;
  transform: scale(0);
  transform-origin: var(--%NS%mat-slider-value-indicator-transform-origin, 0 28px);
  transition: transform 100ms cubic-bezier(0.4, 0, 1, 1);
  word-break: normal;
  background-color: var(--%NS%mat-slider-label-container-color, var(--%NS%mat-sys-primary));
  color: var(--%NS%mat-slider-label-label-text-color, var(--%NS%mat-sys-on-primary));
  width: var(--%NS%mat-slider-value-indicator-width, 28px);
  height: var(--%NS%mat-slider-value-indicator-height, 28px);
  padding: var(--%NS%mat-slider-value-indicator-padding, 0);
  opacity: var(--%NS%mat-slider-value-indicator-opacity, 1);
  border-radius: var(--%NS%mat-slider-value-indicator-border-radius, 50% 50% 50% 0);
}
.mdc-slider__thumb--with-indicator .mdc-slider__value-indicator {
  transition: transform 100ms cubic-bezier(0, 0, 0.2, 1);
  transform: scale(1);
}
.mdc-slider__value-indicator::before {
  border-left: 6px solid transparent;
  border-right: 6px solid transparent;
  border-top: 6px solid;
  bottom: -5px;
  content: "";
  height: 0;
  left: 50%;
  position: absolute;
  transform: translateX(-50%);
  width: 0;
  display: var(--%NS%mat-slider-value-indicator-caret-display, none);
  border-top-color: var(--%NS%mat-slider-label-container-color, var(--%NS%mat-sys-primary));
}
.mdc-slider__value-indicator::after {
  position: absolute;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  top: 0;
  left: 0;
  border: 1px solid transparent;
  border-radius: inherit;
  content: "";
  pointer-events: none;
}
@media (forced-colors: active) {
  .mdc-slider__value-indicator::after {
    border-color: CanvasText;
  }
}

.mdc-slider__value-indicator-text {
  text-align: center;
  width: var(--%NS%mat-slider-value-indicator-width, 28px);
  transform: var(--%NS%mat-slider-value-indicator-text-transform, rotate(45deg));
  font-family: var(--%NS%mat-slider-label-label-text-font, var(--%NS%mat-sys-label-medium-font));
  font-size: var(--%NS%mat-slider-label-label-text-size, var(--%NS%mat-sys-label-medium-size));
  font-weight: var(--%NS%mat-slider-label-label-text-weight, var(--%NS%mat-sys-label-medium-weight));
  line-height: var(--%NS%mat-slider-label-label-text-line-height, var(--%NS%mat-sys-label-medium-line-height));
  letter-spacing: var(--%NS%mat-slider-label-label-text-tracking, var(--%NS%mat-sys-label-medium-tracking));
}

.mdc-slider__thumb {
  -webkit-user-select: none;
  user-select: none;
  display: flex;
  left: -24px;
  outline: none;
  position: absolute;
  height: 48px;
  width: 48px;
  pointer-events: none;
}
.mdc-slider--discrete .mdc-slider__thumb {
  transition: transform 80ms ease;
}
.mdc-slider--disabled .mdc-slider__thumb {
  pointer-events: none;
}

.mdc-slider__thumb--top {
  z-index: 1;
}

.mdc-slider__thumb-knob {
  position: absolute;
  box-sizing: border-box;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  border-style: solid;
  width: var(--%NS%mat-slider-handle-width, 20px);
  height: var(--%NS%mat-slider-handle-height, 20px);
  border-width: calc(var(--%NS%mat-slider-handle-height, 20px) / 2) calc(var(--%NS%mat-slider-handle-width, 20px) / 2);
  box-shadow: var(--%NS%mat-slider-handle-elevation, var(--%NS%mat-sys-level1));
  background-color: var(--%NS%mat-slider-handle-color, var(--%NS%mat-sys-primary));
  border-color: var(--%NS%mat-slider-handle-color, var(--%NS%mat-sys-primary));
  border-radius: var(--%NS%mat-slider-handle-shape, var(--%NS%mat-sys-corner-full));
}
.mdc-slider__thumb:hover .mdc-slider__thumb-knob {
  background-color: var(--%NS%mat-slider-hover-handle-color, var(--%NS%mat-sys-primary));
  border-color: var(--%NS%mat-slider-hover-handle-color, var(--%NS%mat-sys-primary));
}
.mdc-slider__thumb--focused .mdc-slider__thumb-knob {
  background-color: var(--%NS%mat-slider-focus-handle-color, var(--%NS%mat-sys-primary));
  border-color: var(--%NS%mat-slider-focus-handle-color, var(--%NS%mat-sys-primary));
}
.mdc-slider--disabled .mdc-slider__thumb-knob {
  background-color: var(--%NS%mat-slider-disabled-handle-color, var(--%NS%mat-sys-on-surface));
  border-color: var(--%NS%mat-slider-disabled-handle-color, var(--%NS%mat-sys-on-surface));
}
.mdc-slider__thumb--top .mdc-slider__thumb-knob, .mdc-slider__thumb--top.mdc-slider__thumb:hover .mdc-slider__thumb-knob, .mdc-slider__thumb--top.mdc-slider__thumb--focused .mdc-slider__thumb-knob {
  border: solid 1px #fff;
  box-sizing: content-box;
  border-color: var(--%NS%mat-slider-with-overlap-handle-outline-color, var(--%NS%mat-sys-on-primary));
  border-width: var(--%NS%mat-slider-with-overlap-handle-outline-width, 1px);
}

.mdc-slider__tick-marks {
  align-items: center;
  box-sizing: border-box;
  display: flex;
  height: 100%;
  justify-content: space-between;
  padding: 0 1px;
  position: absolute;
  width: 100%;
}

.mdc-slider__tick-mark--active,
.mdc-slider__tick-mark--inactive {
  width: var(--%NS%mat-slider-with-tick-marks-container-size, 2px);
  height: var(--%NS%mat-slider-with-tick-marks-container-size, 2px);
  border-radius: var(--%NS%mat-slider-with-tick-marks-container-shape, var(--%NS%mat-sys-corner-full));
}

.mdc-slider__tick-mark--inactive {
  opacity: var(--%NS%mat-slider-with-tick-marks-inactive-container-opacity, 0.38);
  background-color: var(--%NS%mat-slider-with-tick-marks-inactive-container-color, var(--%NS%mat-sys-on-surface-variant));
}
.mdc-slider--disabled .mdc-slider__tick-mark--inactive {
  opacity: var(--%NS%mat-slider-with-tick-marks-inactive-container-opacity, 0.38);
  background-color: var(--%NS%mat-slider-with-tick-marks-disabled-container-color, var(--%NS%mat-sys-on-surface));
}

.mdc-slider__tick-mark--active {
  opacity: var(--%NS%mat-slider-with-tick-marks-active-container-opacity, 0.38);
  background-color: var(--%NS%mat-slider-with-tick-marks-active-container-color, var(--%NS%mat-sys-on-primary));
}

.mdc-slider__input {
  cursor: pointer;
  left: 2px;
  margin: 0;
  height: 44px;
  opacity: 0;
  position: absolute;
  top: 2px;
  width: 44px;
  box-sizing: content-box;
}
.mdc-slider__input.mat-mdc-slider-input-no-pointer-events {
  pointer-events: none;
}
.mdc-slider__input.mat-slider__right-input {
  left: auto;
  right: 0;
}

.mat-mdc-slider {
  display: inline-block;
  box-sizing: border-box;
  outline: none;
  vertical-align: middle;
  cursor: pointer;
  height: 48px;
  margin: 0 8px;
  position: relative;
  touch-action: pan-y;
  width: auto;
  min-width: 112px;
  -webkit-tap-highlight-color: transparent;
}
.mat-mdc-slider.mdc-slider--disabled {
  cursor: auto;
  opacity: 0.38;
}
.mat-mdc-slider.mdc-slider--disabled .mdc-slider__input {
  cursor: auto;
}
.mat-mdc-slider .mdc-slider__thumb,
.mat-mdc-slider .mdc-slider__track--active_fill {
  transition-duration: 0ms;
}
.mat-mdc-slider.mat-mdc-slider-with-animation .mdc-slider__thumb,
.mat-mdc-slider.mat-mdc-slider-with-animation .mdc-slider__track--active_fill {
  transition-duration: 80ms;
}
.mat-mdc-slider.mdc-slider--discrete .mdc-slider__thumb,
.mat-mdc-slider.mdc-slider--discrete .mdc-slider__track--active_fill {
  transition-duration: 0ms;
}
.mat-mdc-slider.mat-mdc-slider-with-animation .mdc-slider__thumb,
.mat-mdc-slider.mat-mdc-slider-with-animation .mdc-slider__track--active_fill {
  transition-duration: 80ms;
}
.mat-mdc-slider .mat-ripple .mat-ripple-element {
  background-color: var(--%NS%mat-slider-ripple-color, var(--%NS%mat-sys-primary));
}
.mat-mdc-slider .mat-ripple .mat-mdc-slider-hover-ripple {
  background-color: var(--%NS%mat-slider-hover-state-layer-color, color-mix(in srgb, var(--%NS%mat-sys-primary) 5%, transparent));
}
.mat-mdc-slider .mat-ripple .mat-mdc-slider-focus-ripple,
.mat-mdc-slider .mat-ripple .mat-mdc-slider-active-ripple {
  background-color: var(--%NS%mat-slider-focus-state-layer-color, color-mix(in srgb, var(--%NS%mat-sys-primary) 20%, transparent));
}
.mat-mdc-slider._mat-animation-noopable.mdc-slider--discrete .mdc-slider__thumb, .mat-mdc-slider._mat-animation-noopable.mdc-slider--discrete .mdc-slider__track--active_fill,
.mat-mdc-slider._mat-animation-noopable .mdc-slider__value-indicator {
  transition: none;
}
.mat-mdc-slider .mat-focus-indicator::before {
  border-radius: 50%;
}

.mdc-slider__thumb--focused .mat-focus-indicator::before {
  content: "";
}
`],encapsulation:2})})()}return s})(),ce={provide:ht,useExisting:nt(()=>gt),multi:!0},ue={provide:ht,useExisting:nt(()=>ft),multi:!0},gt=(()=>{class s{_ngZone=u(Z);_elementRef=u(j);_cdr=u(z);_slider=u(Q);_platform=u(Y);_listenerCleanups;get value(){return M(this._hostElement.value,0)}set value(t){t===null&&(t=this._getDefaultValue()),t=isNaN(t)?0:t;let e=t+"";if(!this._hasSetInitialValue){this._initialValue=e;return}this._isActive||this._setValue(e)}_setValue(t){this._hostElement.value=t,this._updateThumbUIByValue(),this._slider._onValueChange(this),this._cdr.detectChanges(),this._slider._cdr.markForCheck()}valueChange=new F;dragStart=new F;dragEnd=new F;get translateX(){return this._slider.min>=this._slider.max?(this._translateX=this._tickMarkOffset,this._translateX):(this._translateX===void 0&&(this._translateX=this._calcTranslateXByValue()),this._translateX)}set translateX(t){this._translateX=t}_translateX;thumbPosition=n.END;get min(){return M(this._hostElement.min,0)}set min(t){this._hostElement.min=t+"",this._cdr.detectChanges()}get max(){return M(this._hostElement.max,0)}set max(t){this._hostElement.max=t+"",this._cdr.detectChanges()}get step(){return M(this._hostElement.step,0)}set step(t){this._hostElement.step=t+"",this._cdr.detectChanges()}get disabled(){return V(this._hostElement.disabled)}set disabled(t){this._hostElement.disabled=t,this._cdr.detectChanges(),this._slider.disabled!==this.disabled&&(this._slider.disabled=this.disabled)}get percentage(){return this._slider.min>=this._slider.max?this._slider._isRtl()?1:0:(this.value-this._slider.min)/(this._slider.max-this._slider.min)}get fillPercentage(){return this._slider._cachedWidth?this._translateX===0?0:this.translateX/this._slider._cachedWidth:this._slider._isRtl()?1:0}_hostElement=this._elementRef.nativeElement;_valuetext=tt("");_knobRadius=8;_tickMarkOffset=3;_isActive=!1;_isFocused=!1;_setIsFocused(t){this._isFocused=t}_hasSetInitialValue=!1;_initialValue;_formControl;_destroyed=new Rt;_skipUIUpdate=!1;_onChangeFn;_onTouchedFn=()=>{};_isControlInitialized=!1;constructor(){let t=u(rt);this._ngZone.runOutsideAngular(()=>{this._listenerCleanups=[t.listen(this._hostElement,"pointerdown",this._onPointerDown.bind(this)),t.listen(this._hostElement,"pointermove",this._onPointerMove.bind(this)),t.listen(this._hostElement,"pointerup",this._onPointerUp.bind(this))]})}ngOnDestroy(){this._listenerCleanups.forEach(t=>t()),this._destroyed.next(),this._destroyed.complete(),this.dragStart.complete(),this.dragEnd.complete()}initProps(){this._updateWidthInactive(),this.disabled!==this._slider.disabled&&(this._slider.disabled=!0),this.step=this._slider.step,this.min=this._slider.min,this.max=this._slider.max,this._initValue()}initUI(){this._updateThumbUIByValue()}_initValue(){this._hasSetInitialValue=!0,this._initialValue===void 0?this.value=this._getDefaultValue():(this._hostElement.value=this._initialValue,this._updateThumbUIByValue(),this._slider._onValueChange(this),this._cdr.detectChanges())}_getDefaultValue(){return this.min}_onBlur(){this._setIsFocused(!1),this._onTouchedFn()}_onFocus(){this._slider._setTransition(!1),this._slider._updateTrackUI(this),this._setIsFocused(!0)}_onChange(){this.valueChange.emit(this.value),this._isActive&&this._updateThumbUIByValue({withAnimation:!0})}_onInput(){this._onChangeFn?.(this.value),(this._slider.step||!this._isActive)&&this._updateThumbUIByValue({withAnimation:!this._isActive}),this._slider._onValueChange(this)}_onNgControlValueChange(){(!this._isActive||!this._isFocused)&&(this._slider._onValueChange(this),this._updateThumbUIByValue()),this._slider.disabled=this._formControl.disabled}_onPointerDown(t){if(!(this.disabled||t.button!==0)){if(this._platform.IOS){let e=this._slider._isCursorOnSliderThumb(t,this._slider._getThumb(this.thumbPosition)._hostElement.getBoundingClientRect());this._isActive=e,this._updateWidthActive(),this._slider._updateDimensions();return}this._isActive=!0,this._setIsFocused(!0),this._updateWidthActive(),this._slider._updateDimensions(),this._slider.step||this._updateThumbUIByPointerEvent(t,{withAnimation:!0}),this.disabled||(this._handleValueCorrection(t),this.dragStart.emit({source:this,parent:this._slider,value:this.value}))}}_handleValueCorrection(t){this._skipUIUpdate=!0,setTimeout(()=>{this._skipUIUpdate=!1,this._fixValue(t)},0)}_fixValue(t){let e=t.clientX-this._slider._cachedLeft,i=this._slider._cachedWidth,o=this._slider.step===0?1:this._slider.step,d=Math.floor((this._slider.max-this._slider.min)/o),h=this._slider._isRtl()?1-e/i:e/i,r=Math.round(h*d)/d*(this._slider.max-this._slider.min)+this._slider.min,l=Math.round(r/o)*o;if(l===this.value){this._slider._onValueChange(this),this._slider.step>0?this._updateThumbUIByValue():this._updateThumbUIByPointerEvent(t,{withAnimation:this._slider._hasAnimation});return}this.value=l,this.valueChange.emit(this.value),this._onChangeFn?.(this.value),this._slider._onValueChange(this),this._slider.step>0?this._updateThumbUIByValue():this._updateThumbUIByPointerEvent(t,{withAnimation:this._slider._hasAnimation})}_onPointerMove(t){!this._slider.step&&this._isActive&&this._updateThumbUIByPointerEvent(t)}_onPointerUp(){this._isActive&&(this._isActive=!1,this._platform.SAFARI&&this._setIsFocused(!1),this.dragEnd.emit({source:this,parent:this._slider,value:this.value}),setTimeout(()=>this._updateWidthInactive(),this._platform.IOS?10:0))}_clamp(t){let e=this._tickMarkOffset,i=this._slider._cachedWidth-this._tickMarkOffset;return Math.max(Math.min(t,i),e)}_calcTranslateXByValue(){return this._slider._isRtl()?(1-this.percentage)*(this._slider._cachedWidth-this._tickMarkOffset*2)+this._tickMarkOffset:this.percentage*(this._slider._cachedWidth-this._tickMarkOffset*2)+this._tickMarkOffset}_calcTranslateXByPointerEvent(t){return t.clientX-this._slider._cachedLeft}_updateWidthActive(){}_updateWidthInactive(){this._hostElement.style.padding=`0 ${this._slider._inputPadding}px`,this._hostElement.style.width=`calc(100% + ${this._slider._inputPadding-this._tickMarkOffset*2}px)`,this._hostElement.style.left=`-${this._slider._rippleRadius-this._tickMarkOffset}px`}_updateThumbUIByValue(t){this.translateX=this._clamp(this._calcTranslateXByValue()),this._updateThumbUI(t)}_updateThumbUIByPointerEvent(t,e){this.translateX=this._clamp(this._calcTranslateXByPointerEvent(t)),this._updateThumbUI(e)}_updateThumbUI(t){this._slider._setTransition(!!t?.withAnimation),this._slider._onTranslateXChange(this)}writeValue(t){(this._isControlInitialized||t!==null)&&(this.value=t)}registerOnChange(t){this._onChangeFn=t,this._isControlInitialized=!0}registerOnTouched(t){this._onTouchedFn=t}setDisabledState(t){this.disabled=t}focus(){this._hostElement.focus()}blur(){this._hostElement.blur()}static \u0275fac=function(t){return new(t||s)};static \u0275dir=st({type:s,selectors:[["input","matSliderThumb",""]],hostAttrs:["type","range",1,"mdc-slider__input"],hostVars:1,hostBindings:function(t,e){t&1&&C("change",function(){return e._onChange()})("input",function(){return e._onInput()})("blur",function(){return e._onBlur()})("focus",function(){return e._onFocus()}),t&2&&R("aria-valuetext",e._valuetext())},inputs:{value:[2,"value","value",M]},outputs:{valueChange:"valueChange",dragStart:"dragStart",dragEnd:"dragEnd"},exportAs:["matSliderThumb"],features:[L([ce,{provide:mt,useExisting:s}])]})}return s})(),ft=(()=>{class s extends gt{_cdr=u(z);getSibling(){return this._sibling||(this._sibling=this._slider._getInput(this._isEndThumb?n.START:n.END)),this._sibling}_sibling;getMinPos(){let t=this.getSibling();return!this._isLeftThumb&&t?t.translateX:this._tickMarkOffset}getMaxPos(){let t=this.getSibling();return this._isLeftThumb&&t?t.translateX:this._slider._cachedWidth-this._tickMarkOffset}_setIsLeftThumb(){this._isLeftThumb=this._isEndThumb&&this._slider._isRtl()||!this._isEndThumb&&!this._slider._isRtl()}_isLeftThumb=!1;_isEndThumb=!1;constructor(){super(),this._isEndThumb=this._hostElement.hasAttribute("matSliderEndThumb"),this._setIsLeftThumb(),this.thumbPosition=this._isEndThumb?n.END:n.START}_getDefaultValue(){return this._isEndThumb&&this._slider._isRange?this.max:this.min}_onInput(){super._onInput(),this._updateSibling(),this._isActive||this._updateWidthInactive()}_onNgControlValueChange(){super._onNgControlValueChange(),this.getSibling()?._updateMinMax()}_onPointerDown(t){this.disabled||t.button!==0||(this._sibling&&(this._sibling._updateWidthActive(),this._sibling._hostElement.classList.add("mat-mdc-slider-input-no-pointer-events")),super._onPointerDown(t))}_onPointerUp(){super._onPointerUp(),this._sibling&&setTimeout(()=>{this._sibling._updateWidthInactive(),this._sibling._hostElement.classList.remove("mat-mdc-slider-input-no-pointer-events")})}_onPointerMove(t){super._onPointerMove(t),!this._slider.step&&this._isActive&&this._updateSibling()}_fixValue(t){super._fixValue(t),this._sibling?._updateMinMax()}_clamp(t){return Math.max(Math.min(t,this.getMaxPos()),this.getMinPos())}_updateMinMax(){let t=this.getSibling();t&&(this._isEndThumb?(this.min=Math.max(this._slider.min,t.value),this.max=this._slider.max):(this.min=this._slider.min,this.max=Math.min(this._slider.max,t.value)))}_updateWidthActive(){let t=this._slider._rippleRadius*2-this._slider._inputPadding*2,e=(this._slider._cachedWidth+this._slider._inputPadding-t-this._tickMarkOffset*2)*(this._slider.min<this._slider.max?(this.max-this.min)/(this._slider.max-this._slider.min):1)+t;this._hostElement.style.width=`${e}px`,this._hostElement.style.padding=`0 ${this._slider._inputPadding}px`}_updateWidthInactive(){let t=this.getSibling();if(!t)return;let e=this._slider._cachedWidth-this._tickMarkOffset*2,i=this._isEndThumb?this.value-(this.value-t.value)/2:this.value+(t.value-this.value)/2,o=this._isEndThumb?(this.max-i)/(this._slider.max-this._slider.min):(i-this.min)/(this._slider.max-this._slider.min),d=this._slider.min<this._slider.max?o:1,h=this._slider._rippleRadius;d===1?h=48:d===0&&(h=0);let r=e*d+h;this._hostElement.style.width=`${r}px`,this._hostElement.style.padding="0px",this._isLeftThumb?(this._hostElement.style.left=`-${this._slider._rippleRadius-this._tickMarkOffset}px`,this._hostElement.style.right="auto"):(this._hostElement.style.left="auto",this._hostElement.style.right=`-${this._slider._rippleRadius-this._tickMarkOffset}px`)}_updateStaticStyles(){this._hostElement.classList.toggle("mat-slider__right-input",!this._isLeftThumb)}_updateSibling(){let t=this.getSibling();t&&(t._updateMinMax(),this._isActive?t._updateWidthActive():t._updateWidthInactive())}writeValue(t){(this._isControlInitialized||t!==null)&&(this.value=t,this._updateWidthInactive(),this._updateSibling())}_setValue(t){super._setValue(t),this._updateWidthInactive(),this._updateSibling()}static \u0275fac=function(t){return new(t||s)};static \u0275dir=st({type:s,selectors:[["input","matSliderStartThumb",""],["input","matSliderEndThumb",""]],exportAs:["matSliderRangeThumb"],features:[L([ue,{provide:_t,useExisting:s}]),wt]})}return s})(),me=(()=>{class s{static \u0275fac=function(t){return new(t||s)};static \u0275mod=Mt({type:s});static \u0275inj=yt({imports:[Zt,jt]})}return s})(),bt=(s,a)=>a.id;function _e(s,a){s&1&&S(0,"app-form-flow",1),s&2&&b("loading",!0)}function pe(s,a){if(s&1){let t=q();p(0,"app-form-flow",5),U(),Ot("ngModelChange",function(e){O(t);let i=g(4);return Et(i.typeDraft,e)||(i.typeDraft=e),E(e)}),_()}if(s&2){let t=g(4);b("model",t.typeFlow),At("ngModel",t.typeDraft),b("disabled",t.saving()),B()}}function ge(s,a){if(s&1){let t=q();p(0,"div",8)(1,"h4"),N(2),y(3,"i18n"),_(),p(4,"span",9),N(5),_()(),p(6,"div",10)(7,"mat-slider",11)(8,"input",12),y(9,"i18n"),U(),C("ngModelChange",function(e){O(t);let i=g(5);return E(i.onAgeMinChange(e))}),_(),p(10,"input",13),y(11,"i18n"),U(),C("ngModelChange",function(e){O(t);let i=g(5);return E(i.onAgeMaxChange(e))}),_()()(),p(12,"div",8)(13,"h4"),N(14),y(15,"i18n"),_(),p(16,"span",9),N(17),_()(),p(18,"div",10)(19,"mat-slider",11)(20,"input",12),y(21,"i18n"),U(),C("ngModelChange",function(e){O(t);let i=g(5);return E(i.onHeightMinChange(e))}),_(),p(22,"input",13),y(23,"i18n"),U(),C("ngModelChange",function(e){O(t);let i=g(5);return E(i.onHeightMaxChange(e))}),_()()()}if(s&2){let t=g(5);c(2),D(T(3,20,"age.range")),c(3),ot("",t.filterDraft.ageMin," - ",t.filterDraft.ageMax),c(2),b("min",t.minAgeBound)("max",t.maxAgeBound)("step",1),c(),b("ngModel",t.filterDraft.ageMin),R("aria-label",T(9,22,"age.range")+" min"),B(),c(2),b("ngModel",t.filterDraft.ageMax),R("aria-label",T(11,24,"age.range")+" max"),B(),c(4),D(T(15,26,"height.range.cm")),c(3),ot("",t.filterDraft.heightMinCm," - ",t.filterDraft.heightMaxCm),c(2),b("min",t.minHeightBoundCm)("max",t.maxHeightBoundCm)("step",1),c(),b("ngModel",t.filterDraft.heightMinCm),R("aria-label",T(21,28,"height.range.cm")+" min"),B(),c(2),b("ngModel",t.filterDraft.heightMaxCm),R("aria-label",T(23,30,"height.range.cm")+" max"),B()}}function fe(s,a){if(s&1){let t=q();p(0,"div",7)(1,"span"),N(2),y(3,"i18n"),_(),p(4,"app-menu",14),C("itemSelect",function(e){O(t);let i=g(5);return E(i.onGameFilterMenuSelect(e))}),_()()}if(s&2){let t=a.$implicit,e=g(5).menus[t];c(2),D(T(3,6,e.title)),c(2),b("title",e.title)("filterable",e.searchable)("trigger",e.trigger)("model",e.model),R("data-guide-control","home-filter-"+t)}}function be(s,a){if(s&1&&(p(0,"section")(1,"div",6)(2,"h3"),N(3),y(4,"i18n"),_()(),k(5,ge,24,32),$(6,fe,5,8,"div",7,Vt),_()),s&2){let t=a.$implicit;X(lt("game-filter-group game-filter-group-",t.id)),R("data-guide-field",t.id==="basics"?"home-filter-basics":null),c(3),D(T(4,6,t.id)),c(2),x(t.id==="basics"?5:-1),c(),H(t.kinds)}}function ve(s,a){if(s&1&&(p(0,"div"),k(1,pe,1,3,"app-form-flow",4),$(2,be,8,8,"section",3,bt),_()),s&2){let t=a.$implicit,e=g(3);X(lt("game-filter-layout-col game-filter-layout-col-",t.id)),c(),x(t.id==="basics"&&e.typeDraft?1:-1),c(),H(t.sections)}}function ke(s,a){if(s&1&&(p(0,"div",2)(1,"div"),$(2,ve,4,4,"div",3,bt),_()()),s&2){let t=g(2);c(),it("game-filter-layout-columns",t.columns.length>1),c(),H(t.columns)}}function xe(s,a){if(s&1&&(p(0,"app-popup",0),k(1,_e,1,1,"app-form-flow",1)(2,ke,4,2,"div",2),_()),s&2){let t=g();b("model",t.gameFilterPopupModel())("zIndex",t.gameFilterPopupZIndex),c(),x(t.preparing()?1:2)}}var Me={campaignKind:Gt.map(s=>v({id:s,label:"campaign.kind."+s},oe[s])),campaignCategory:[{id:"all",label:"groups.category.all",icon:"category",palette:"teal"},...Kt.map(s=>v({id:s,label:"campaign.category."+s},le[s]))]},ye=class J{context=null;saving=vt(!1);closed=new F;picker=u(ee);profiles=u(Dt);typeDraft;typeFlow={title:"",layout:"grouped",header:!1,deferPreparation:!1,allowMenuOverflow:!0,steps:[{id:"game-type",title:"",chrome:"none",controls:[{id:"gameType",kind:"game-type",bind:"gameType",layout:"wide",guideFieldId:"home-mode"}]}]};filterDraft;preparing=tt(!0);cancelPreparation=null;explanationGuide=u(Ut);unregisterExplanationContext=null;cachedProfileFieldMenus=null;menus={};get profileFieldMenus(){return this.cachedProfileFieldMenus??=new Map(ie.convert(null,{imageEditor:"external",showHeader:!1,showSave:!1}).steps.flatMap(a=>a.controls).filter(a=>a.kind==="menu").map(a=>[a.id,a.config]))}ngAfterViewInit(){this.cancelPreparation=Bt(()=>{this.context&&this.prepareMenus(),this.preparing.set(!1),this.cancelPreparation=null})}ngOnDestroy(){this.cancelPreparation?.(),this.unregisterExplanationContext?.(),this.unregisterExplanationContext=null}profileFieldIds={interests:"interests",values:"values",physiques:"physique",languages:"languages",genders:"gender",smoking:"smoking",drinking:"drinking",workout:"workout",pets:"pets",familyPlans:"familyPlans",children:"children",loveStyles:"loveStyle",communicationStyles:"communicationStyle",sexualOrientations:"sexualOrientation",religions:"religion"};profileColumns=[{id:"basics",sections:[{id:"basics",kinds:["horoscopes","languages"]},{id:"beliefs",kinds:["values","religions"]}]},{id:"lifestyle",sections:[{id:"lifestyle",kinds:["interests","physiques","smoking","drinking","workout","pets"]}]},{id:"relationships",sections:[{id:"relationships",kinds:["genders","traitLabels","familyPlans","children","loveStyles","communicationStyles","sexualOrientations"]}]}];columns=this.profileColumns;ngOnChanges(a){a.context&&(this.context?this.unregisterExplanationContext??=this.explanationGuide.registerContext("home.filters"):(this.unregisterExplanationContext?.(),this.unregisterExplanationContext=null),this.context&&(this.typeDraft=this.context.gameType?{gameType:this.context.gameType}:void 0,this.filterDraft=re(this.context.filter),this.columns=this.context.work?[{id:"campaign",sections:[{id:"campaign.title",kinds:["campaignKind","campaignCategory"]}]}]:this.profileColumns,this.preparing()||this.prepareMenus()))}onEscapePressed(a){a.defaultPrevented||this.picker.activityInvitePopup()||this.profiles.profileViewOpen()||(a.preventDefault(),a.stopPropagation(),this.requestClose())}minAgeBound=18;maxAgeBound=120;minHeightBoundCm=40;maxHeightBoundCm=250;gameFilterPopupModel=et(()=>{let a=this.context?.work;return{title:a?"home.filters":"game.filters",ariaLabel:a?"home.filters":"home.filters.aria",closeAriaLabel:"close.filter.popup",size:a?"default":"wide",height:a?"auto":"full",headerTone:"accent",bodyLayout:a?"overflow":"fill",backdropTone:"dim",closeOnBackdrop:!this.saving(),headerControls:this.gameFilterPopupHeaderControls(),onClose:t=>this.requestClose(t),onMenuSelect:t=>this.onGameFilterMenuSelect(t.itemSelect)}});gameFilterPopupZIndex=10020;gameFilterPopupHeaderControls(){return[{kind:"menu",id:"game-filter-actions",menuKind:"inline",items:this.gameFilterPopupActionItems(),panelAlign:"end",closeOnSelect:!1}]}gameFilterPopupActionItems(){return[{id:"game-filter-apply",icon:"check",kind:"action",palette:"green",disabled:this.saving()||this.preparing(),ariaLabel:this.saving()?"saving.filters":"apply.filters",progress:this.saving()?{state:"loading",shape:"circle"}:null,context:{kind:"apply"}}]}titles={campaignKind:"guide.work.home.work-kind.label",campaignCategory:"category",interests:"interest",values:"values",physiques:"physique",languages:"profile.languages",genders:"gender",horoscopes:"profile.horoscope",traitLabels:"top.trait",smoking:"smoking",drinking:"drinking",workout:"workout",pets:"pets",familyPlans:"family.plans",children:"children",loveStyles:"love.style",communicationStyles:"communication.style",sexualOrientations:"sexual.orientation",religions:"religion"};prepareMenus(){let a=this.columns.flatMap(t=>t.sections.flatMap(e=>e.kinds));for(let t of a){if(t==="campaignKind"||t==="campaignCategory"){this.menus[t]=this.campaignMenu(t);continue}let e=this.profileFieldIds[t],i=this.titles[t];this.menus[t]={title:i,searchable:t==="languages"||t==="interests"||t==="values",trigger:P(v(v(P(v({},e&&this.profileFieldMenus.get(e)?.trigger),{label:void 0}),t==="horoscopes"?{icon:"brightness_5",palette:"gold"}:{}),t==="traitLabels"?{icon:"stars",palette:"pink"}:{}),{layout:"field",ariaLabel:i}),model:this.filterMenuModel(t)}}}campaignMenu(a){let t=this.titles[a],e=this.filterDraft[a]??(a==="campaignKind"?"both":"all"),i={layout:"field",ariaLabel:t};return{title:t,searchable:!1,trigger:i,model:{summary:{maxLabels:1},groups:[{id:a,items:Me[a].map(({id:o,label:d,icon:h,palette:r})=>{let l=o===e;return l&&(i.icon=h,i.palette=r),{id:o,label:d,icon:h,palette:r,value:o,kind:"radio",surface:"tinted",showCheck:!0,checked:l,active:l,context:{kind:a,value:o}}})}]}}}filterMenuModel(a){let t=this.profileFieldMenus.get(this.profileFieldIds[a]??""),e=t?.model?.groups??[{id:`game-filter-${a}`,label:this.titles[a],items:t?.items??[]}];if(a==="horoscopes"?e=[{id:"horoscopes",items:Object.entries(dt.profileHoroscopeMetaBySign).map(([r,l])=>P(v({id:r,value:r},l),{iconKind:"text",surface:"tinted"}))}]:a==="traitLabels"&&(e=[{id:"traits",items:dt.personalityTraitCatalog.map(r=>({id:r.id,value:r.label,label:r.labelKey,icon:r.icon,surface:"tinted",palette:ae("trait",r.label).menuPalette}))}]),a==="languages"){let r=e.flatMap(l=>l.items??[]);e=[{id:"languages-a-h",label:"A\u2013H"},{id:"languages-i-z",label:"I\u2013Z"}].map((l,m)=>P(v({},l),{icon:"language",palette:t?.trigger?.palette,items:r.filter(f=>`${f.value}`.toLowerCase()<"i"==(m===0)).sort((f,K)=>`${f.value}`.localeCompare(`${K.value}`))}))}let i=new Set(this.filterDraft[a].map(r=>r.trim().toLowerCase())),o=new Set,d=r=>{let l=`${r.value??r.id}`,m=l.trim().toLowerCase();o.add(m);let f=i.has(m);return{label:r.label,icon:r.icon,iconKind:r.iconKind,palette:r.palette,surface:r.surface,togglePalette:r.togglePalette,id:`game-filter-${a}-${r.id}`,value:l,kind:"checkbox",checked:f,active:f,removable:f,disabled:!1,closeOnSelect:!1,context:{kind:a,value:l}}},h=e.map(r=>P(v({},r),{headerActions:void 0,items:(r.items??[]).map(d)}));for(let r of this.filterDraft[a])o.has(r.trim().toLowerCase())||h[0].items.push(d({id:r,value:r,label:r}));return{layout:"tabs",maxSelected:null,groups:h,summary:{emptyLabel:"any",maxLabels:2,counter:"overflow"}}}onGameFilterMenuSelect(a){let t=a.context;if(!t)return;if(t.kind==="apply"){this.apply();return}let e=`${a.value??t.value}`.trim();if(e){if(t.kind==="campaignKind"||t.kind==="campaignCategory"){this.filterDraft=P(v({},this.filterDraft),{[t.kind]:e}),this.menus[t.kind]=this.campaignMenu(t.kind);return}if(a.action==="remove"){this.removeFilterMenuValue(t.kind,e,a.sourceEvent);return}this.toggleGameFilterMenuValue(t.kind,e)}}requestClose(a){a?.stopPropagation(),!this.saving()&&this.closed.emit(null)}apply(){this.saving()||this.preparing()||this.closed.emit(v(v({},ne(this.filterDraft)),this.typeDraft))}updateSelection(a,t){this.filterDraft[a]=t,this.menus[a].model=this.filterMenuModel(a)}toggleGameFilterMenuValue(a,t){this.updateSelection(a,this.toggleArraySelection(this.filterDraft[a],t))}removeFilterMenuValue(a,t,e){e?.stopPropagation(),this.updateSelection(a,this.filterDraft[a].filter(i=>i.trim().toLowerCase()!==t.trim().toLowerCase()))}onAgeMinChange(a){this.filterDraft.ageMin=Number(a),this.filterDraft.ageMin>this.filterDraft.ageMax&&(this.filterDraft.ageMax=this.filterDraft.ageMin)}onAgeMaxChange(a){this.filterDraft.ageMax=Number(a),this.filterDraft.ageMax<this.filterDraft.ageMin&&(this.filterDraft.ageMin=this.filterDraft.ageMax)}onHeightMinChange(a){this.filterDraft.heightMinCm=Number(a),this.filterDraft.heightMinCm>this.filterDraft.heightMaxCm&&(this.filterDraft.heightMaxCm=this.filterDraft.heightMinCm)}onHeightMaxChange(a){this.filterDraft.heightMaxCm=Number(a),this.filterDraft.heightMaxCm<this.filterDraft.heightMinCm&&(this.filterDraft.heightMinCm=this.filterDraft.heightMaxCm)}toggleArraySelection(a,t){let e=t.trim().toLowerCase();return a.some(i=>i.trim().toLowerCase()===e)?a.filter(i=>i.trim().toLowerCase()!==e):[...a,t]}static \u0275fac=function(a){return new(a||J)};static \u0275cmp=G({type:J,selectors:[["app-home-game-filter-popup"]],hostBindings:function(a,t){a&1&&C("keydown.escape",function(e){return t.onEscapePressed(e)},xt)},inputs:{context:"context",saving:[1,"saving"]},outputs:{closed:"closed"},features:[kt],decls:1,vars:1,consts:[[3,"model","zIndex"],[3,"loading"],[1,"game-filter-body"],[3,"class"],[1,"game-type-flow",3,"model","ngModel","disabled"],[1,"game-type-flow",3,"ngModelChange","model","ngModel","disabled"],[1,"game-filter-group-head"],[1,"game-filter-menu-field"],[1,"game-filter-section-head"],[1,"game-filter-value-badge"],[1,"game-filter-slider-wrap"],[3,"min","max","step"],["matSliderStartThumb","",3,"ngModelChange","ngModel"],["matSliderEndThumb","",3,"ngModelChange","ngModel"],["kind","select",1,"game-filter-menu",3,"itemSelect","title","filterable","trigger","model"]],template:function(a,t){a&1&&k(0,xe,3,3,"app-popup",0),a&2&&x(t.context?0:-1)},dependencies:[Ft,se,zt,Lt,Wt,Xt,me,he,ft,$t,Ht],styles:["[_nghost-%COMP%]{display:contents}.game-filter-body[_ngcontent-%COMP%]{position:relative;flex:1 1 auto;min-height:0;width:100%;height:100%;box-sizing:border-box;display:grid;overflow:auto;padding:.4rem;grid-template-columns:1fr;gap:.72rem;align-items:start}.game-filter-layout-columns[_ngcontent-%COMP%]{grid-column:1/-1;display:grid;grid-template-columns:1fr;gap:.72rem;align-items:start}.game-filter-layout-col[_ngcontent-%COMP%]{min-width:0;display:grid;gap:.72rem;align-content:start}.game-type-flow[_ngcontent-%COMP%]{border:1px solid #e9a1a5;border-radius:14px;overflow:clip;align-self:start}.game-filter-group[_ngcontent-%COMP%]{border:1px solid rgba(105,126,156,.24);border-radius:14px;background:linear-gradient(180deg,#f8fbff,#edf4ff);padding:.62rem;display:grid;gap:.48rem}.game-filter-group-head[_ngcontent-%COMP%]{display:flex;align-items:center;justify-content:space-between;padding-bottom:.22rem;border-bottom:1px solid rgba(74,102,139,.22)}.game-filter-group-head[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{margin:0;font-size:.84rem;letter-spacing:.01em;color:#20385c}.game-filter-group-basics[_ngcontent-%COMP%]{background:linear-gradient(180deg,#f2f7ff,#e8f0fb);border-color:#3a6ca847}.game-filter-group-basics[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]{border-bottom-color:#3a6ca83d}.game-filter-group-basics[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{color:#214772}.game-filter-group-beliefs[_ngcontent-%COMP%]{background:linear-gradient(180deg,#f4f1ff,#ebe6fb);border-color:#6254a347}.game-filter-group-beliefs[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]{border-bottom-color:#6254a33d}.game-filter-group-beliefs[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{color:#4f438b}.game-filter-group-lifestyle[_ngcontent-%COMP%]{background:linear-gradient(180deg,#eef8f3,#e4f2ea);border-color:#317c5247}.game-filter-group-lifestyle[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]{border-bottom-color:#317c523d}.game-filter-group-lifestyle[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{color:#2f6f45}.game-filter-group-relationships[_ngcontent-%COMP%]{background:linear-gradient(180deg,#fff4ee,#f7e9df);border-color:#a05a3347;grid-template-columns:1fr;align-content:start}.game-filter-group-relationships[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]{border-bottom-color:#a05a333d;grid-column:1/-1}.game-filter-group-relationships[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{color:#7d4e33}.game-filter-section-head[_ngcontent-%COMP%]{display:flex;align-items:center;justify-content:space-between;gap:.4rem}.game-filter-section-head[_ngcontent-%COMP%]   h4[_ngcontent-%COMP%]{margin:0;font-size:.82rem;color:#213b5f}.game-filter-value-badge[_ngcontent-%COMP%]{border:1px solid rgba(39,73,114,.22);border-radius:999px;background:linear-gradient(180deg,#f0f6ff,#e6eefb);color:#22436a;font-size:.74rem;font-weight:800;line-height:1;padding:.26rem .5rem;white-space:nowrap}.game-filter-slider-wrap[_ngcontent-%COMP%]{display:grid;gap:.44rem;padding:0 2rem;overflow:hidden}.game-filter-slider-wrap[_ngcontent-%COMP%]   mat-slider[_ngcontent-%COMP%]{width:100%}.game-filter-group-basics[_ngcontent-%COMP%]   .game-filter-slider-wrap[_ngcontent-%COMP%]   mat-slider[_ngcontent-%COMP%]{--%NS%mdc-slider-active-track-color: #2f6fbe;--%NS%mdc-slider-inactive-track-color: rgba(57, 88, 130, .36);--%NS%mdc-slider-handle-color: #1463be;--%NS%mdc-slider-focus-handle-color: #1463be;--%NS%mdc-slider-hover-handle-color: #1463be;--%NS%mdc-slider-pressed-handle-color: #0f5bac}[_nghost-%COMP%]     .game-filter-slider-wrap .mdc-slider__thumb:before, [_nghost-%COMP%]     .game-filter-slider-wrap .mdc-slider__thumb:after{display:none}[_nghost-%COMP%]     .game-filter-group-basics .game-filter-slider-wrap .mdc-slider__track--inactive{background-color:#3958825c!important;opacity:1}[_nghost-%COMP%]     .game-filter-group-basics .game-filter-slider-wrap .mdc-slider__track--active_fill{border-color:#2f6fbe!important}.game-filter-menu-field[_ngcontent-%COMP%]{min-width:0;display:grid;gap:.24rem}.game-filter-menu-field[_ngcontent-%COMP%] > span[_ngcontent-%COMP%]{min-width:0;color:#213b5f;font-size:.76rem;font-weight:700;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.game-filter-menu[_ngcontent-%COMP%]{display:block;width:100%;min-width:0}.game-filter-layout-columns[_ngcontent-%COMP%]{grid-template-columns:minmax(0,1.05fr) minmax(0,1fr) minmax(0,1fr);align-items:stretch}.game-filter-layout-col[_ngcontent-%COMP%]{align-content:stretch}.game-filter-layout-col-lifestyle[_ngcontent-%COMP%] > .game-filter-group-lifestyle[_ngcontent-%COMP%], .game-filter-layout-col-relationships[_ngcontent-%COMP%] > .game-filter-group-relationships[_ngcontent-%COMP%], .game-filter-layout-col-basics[_ngcontent-%COMP%] > .game-filter-group-beliefs[_ngcontent-%COMP%]{height:100%}.game-filter-layout-col-relationships[_ngcontent-%COMP%] > .game-filter-group-relationships[_ngcontent-%COMP%]{display:flex;flex-direction:column}.game-filter-layout-col-relationships[_ngcontent-%COMP%]   .game-filter-menu-field[_ngcontent-%COMP%]{flex:1 1 0;min-height:0}@media(max-width:760px){.game-filter-body[_ngcontent-%COMP%]{padding:.4rem .4rem calc(.75rem + env(safe-area-inset-bottom));max-height:none;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}.game-filter-layout-columns[_ngcontent-%COMP%]{grid-template-columns:1fr;padding-bottom:calc(.5rem + env(safe-area-inset-bottom))}.game-filter-layout-col[_ngcontent-%COMP%]{align-content:start}.game-filter-layout-col-lifestyle[_ngcontent-%COMP%] > .game-filter-group-lifestyle[_ngcontent-%COMP%], .game-filter-layout-col-relationships[_ngcontent-%COMP%] > .game-filter-group-relationships[_ngcontent-%COMP%], .game-filter-layout-col-basics[_ngcontent-%COMP%] > .game-filter-group-beliefs[_ngcontent-%COMP%]{height:auto}.game-filter-layout-col-relationships[_ngcontent-%COMP%] > .game-filter-group-relationships[_ngcontent-%COMP%]{display:grid;flex-direction:initial}.game-filter-layout-col-relationships[_ngcontent-%COMP%]   .game-filter-menu-field[_ngcontent-%COMP%]{flex:initial}}"]})};export{ye as HomeGameFilterPopupComponent};
