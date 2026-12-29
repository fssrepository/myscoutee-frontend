import{A as bt,dn as U,k as J,ba as d,da as Q,cy as P,ct as R,ch as Z,af as vt,bT as x,b9 as M,ac as y,a_ as kt,bA as xt,i as Mt,ab as q,F as B,an as G,B as yt,J as f,aM as E,b2 as St,a4 as Tt,l as u,a2 as S,cZ as c,Z as o,b0 as g,bs as F,db as L,aL as z,aJ as It,y as tt,ay as T,dg as I,ah as Ct,cW as et,bm as wt,aD as m,cj as it,aR as Rt,p as C,cr as st,cU as W,bo as X,bp as w,aY as O,bk as Nt,bh as at,c as Pt,M as b,c1 as Et,d6 as v,dl as rt,d5 as $,cJ as A,c9 as V,W as nt,bb as H}from"./main-38e89a30.js";import{u as Ot,fo as At,cS as lt,R as Vt,eq as Dt,g as Ut,f0 as Bt,eN as Ft,dT as Lt,c6 as zt,bL as Wt,d9 as Xt,e6 as $t,dd as Ht,bI as Zt,aX as j,al as qt,eO as Gt,bS as ot,dc as dt,bE as ht}from"./chunk-1b4a93d6.js";import{t as jt}from"./chunk-a5499c70.js";import"./chunk-56f57cc6.js";import{ap as Kt,b0 as Yt}from"./chunk-56d53d84.js";import{h as Jt,y as Qt}from"./chunk-ad29cf74.js";var te=["knob"],ee=["valueIndicatorContainer"];function ie(a,s){if(a&1&&(u(0,"div",2,1)(2,"div",5)(3,"span",6),w(4),c()()()),a&2){let t=m();o(4),O(t.valueIndicatorText)}}var se=["trackActive"],ae=["*"];function re(a,s){if(a&1&&S(0,"div"),a&2){let t=s.$implicit,e=s.$index,i=m(3);z(t===0?"mdc-slider__tick-mark--active":"mdc-slider__tick-mark--inactive"),Pt("transform",i._calcTickMarkTransform(e))}}function ne(a,s){if(a&1&&W(0,re,1,4,"div",8,Nt),a&2){let t=m(2);X(t._tickMarks)}}function le(a,s){if(a&1&&(u(0,"div",6,1),x(2,ne,2,0),c()),a&2){let t=m();o(2),M(t._cachedWidth?2:-1)}}function oe(a,s){if(a&1&&S(0,"mat-slider-visual-thumb",7),a&2){let t=m();g("discrete",t.discrete)("thumbPosition",1)("valueIndicatorText",t.startValueIndicatorText)}}var r=(function(a){return a[a.START=1]="START",a[a.END=2]="END",a})(r||{}),N=(function(a){return a[a.ACTIVE=0]="ACTIVE",a[a.INACTIVE=1]="INACTIVE",a})(N||{}),K=new L("_MatSlider"),ct=new L("_MatSliderThumb"),ut=new L("_MatSliderRangeThumb"),mt=new L("_MatSliderVisualThumb"),de=(()=>{class a{_cdr=d(B);_ngZone=d(q);_slider=d(K);_renderer=d(it);_listenerCleanups;discrete=!1;thumbPosition;valueIndicatorText;_ripple;_knob;_valueIndicatorContainer;_sliderInput;_sliderInputEl;_hoverRippleRef;_focusRippleRef;_activeRippleRef;_isHovered=!1;_isActive=!1;_isValueIndicatorVisible=!1;_hostElement=d(G).nativeElement;_platform=d(j);ngAfterViewInit(){let t=this._slider._getInput(this.thumbPosition);t&&(this._ripple.radius=24,this._sliderInput=t,this._sliderInputEl=this._sliderInput._hostElement,this._ngZone.runOutsideAngular(()=>{let e=this._sliderInputEl,i=this._renderer;this._listenerCleanups=[i.listen(e,"pointermove",this._onPointerMove),i.listen(e,"pointerdown",this._onDragStart),i.listen(e,"pointerup",this._onDragEnd),i.listen(e,"pointerleave",this._onMouseLeave),i.listen(e,"focus",this._onFocus),i.listen(e,"blur",this._onBlur)]}))}ngOnDestroy(){this._listenerCleanups?.forEach(t=>t())}_onPointerMove=t=>{if(this._sliderInput._isFocused)return;let e=this._hostElement.getBoundingClientRect(),i=this._slider._isCursorOnSliderThumb(t,e);this._isHovered=i,i?this._showHoverRipple():this._hideRipple(this._hoverRippleRef)};_onMouseLeave=()=>{this._isHovered=!1,this._hideRipple(this._hoverRippleRef)};_onFocus=()=>{this._hideRipple(this._hoverRippleRef),this._showFocusRipple(),this._hostElement.classList.add("mdc-slider__thumb--focused")};_onBlur=()=>{this._isActive||this._hideRipple(this._focusRippleRef),this._isHovered&&this._showHoverRipple(),this._hostElement.classList.remove("mdc-slider__thumb--focused")};_onDragStart=t=>{t.button===0&&(this._isActive=!0,this._showActiveRipple())};_onDragEnd=()=>{this._isActive=!1,this._hideRipple(this._activeRippleRef),this._sliderInput._isFocused||this._hideRipple(this._focusRippleRef),this._platform.SAFARI&&this._showHoverRipple()};_showHoverRipple(){this._isShowingRipple(this._hoverRippleRef)||(this._hoverRippleRef=this._showRipple({enterDuration:0,exitDuration:0}),this._hoverRippleRef?.element.classList.add("mat-mdc-slider-hover-ripple"))}_showFocusRipple(){this._isShowingRipple(this._focusRippleRef)||(this._focusRippleRef=this._showRipple({enterDuration:0,exitDuration:0},!0),this._focusRippleRef?.element.classList.add("mat-mdc-slider-focus-ripple"))}_showActiveRipple(){this._isShowingRipple(this._activeRippleRef)||(this._activeRippleRef=this._showRipple({enterDuration:225,exitDuration:400}),this._activeRippleRef?.element.classList.add("mat-mdc-slider-active-ripple"))}_isShowingRipple(t){return t?.state===dt.FADING_IN||t?.state===dt.VISIBLE}_showRipple(t,e){if(!this._slider.disabled&&(this._showValueIndicator(),this._slider._isRange&&this._slider._getThumb(this.thumbPosition===r.START?r.END:r.START)._showValueIndicator(),!(this._slider._globalRippleOptions?.disabled&&!e)))return this._ripple.launch({animation:this._slider._noopAnimations?{enterDuration:0,exitDuration:0}:t,centered:!0,persistent:!0})}_hideRipple(t){if(t?.fadeOut(),this._isShowingAnyRipple())return;this._slider._isRange||this._hideValueIndicator();let e=this._getSibling();e._isShowingAnyRipple()||(this._hideValueIndicator(),e._hideValueIndicator())}_showValueIndicator(){this._hostElement.classList.add("mdc-slider__thumb--with-indicator")}_hideValueIndicator(){this._hostElement.classList.remove("mdc-slider__thumb--with-indicator")}_getSibling(){return this._slider._getThumb(this.thumbPosition===r.START?r.END:r.START)}_getValueIndicatorContainer(){return this._valueIndicatorContainer?.nativeElement}_getKnob(){return this._knob.nativeElement}_isShowingAnyRipple(){return this._isShowingRipple(this._hoverRippleRef)||this._isShowingRipple(this._focusRippleRef)||this._isShowingRipple(this._activeRippleRef)}static \u0275fac=function(t){return new(t||a)};static \u0275cmp=Z({type:a,selectors:[["mat-slider-visual-thumb"]],viewQuery:function(t,e){if(t&1&&tt(ht,5)(te,5)(ee,5),t&2){let i;T(i=I())&&(e._ripple=i.first),T(i=I())&&(e._knob=i.first),T(i=I())&&(e._valueIndicatorContainer=i.first)}},hostAttrs:[1,"mdc-slider__thumb","mat-mdc-slider-visual-thumb"],inputs:{discrete:"discrete",thumbPosition:"thumbPosition",valueIndicatorText:"valueIndicatorText"},features:[F([{provide:mt,useExisting:a}])],decls:4,vars:2,consts:[["knob",""],["valueIndicatorContainer",""],[1,"mdc-slider__value-indicator-container"],[1,"mdc-slider__thumb-knob"],["matRipple","",1,"mat-focus-indicator",3,"matRippleDisabled"],[1,"mdc-slider__value-indicator"],[1,"mdc-slider__value-indicator-text"]],template:function(t,e){t&1&&(x(0,ie,5,1,"div",2),S(1,"div",3,0)(3,"div",4)),t&2&&(M(e.discrete?0:-1),o(3),g("matRippleDisabled",!0))},dependencies:[ht],styles:[`.mat-mdc-slider-visual-thumb .mat-ripple {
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
`],encapsulation:2})}return a})(),he=(()=>{class a{_ngZone=d(q);_cdr=d(B);_elementRef=d(G);_dir=d($t,{optional:!0});_globalRippleOptions=d(Ht,{optional:!0});_trackActive;_thumbs;_input;_inputs;get disabled(){return this._disabled}set disabled(t){this._disabled=t;let e=this._getInput(r.END),i=this._getInput(r.START);e&&(e.disabled=this._disabled),i&&(i.disabled=this._disabled)}_disabled=!1;get discrete(){return this._discrete}set discrete(t){this._discrete=t,this._updateValueIndicatorUIs()}_discrete=!1;get showTickMarks(){return this._showTickMarks}set showTickMarks(t){this._showTickMarks=t,this._hasViewInitialized&&(this._updateTickMarkUI(),this._updateTickMarkTrackUI())}_showTickMarks=!1;get min(){return this._min}set min(t){let e=t==null||isNaN(t)?this._min:t;this._min!==e&&this._updateMin(e)}_min=0;color;disableRipple=!1;_updateMin(t){let e=this._min;this._min=t,this._isRange?this._updateMinRange({old:e,new:t}):this._updateMinNonRange(t),this._onMinMaxOrStepChange()}_updateMinRange(t){let e=this._getInput(r.END),i=this._getInput(r.START),l=e.value,h=i.value;i.min=t.new,e.min=Math.max(t.new,i.value),i.max=Math.min(e.max,e.value),i._updateWidthInactive(),e._updateWidthInactive(),t.new<t.old?this._onTranslateXChangeBySideEffect(e,i):this._onTranslateXChangeBySideEffect(i,e),l!==e.value&&this._onValueChange(e),h!==i.value&&this._onValueChange(i)}_updateMinNonRange(t){let e=this._getInput(r.END);if(e){let i=e.value;e.min=t,e._updateThumbUIByValue(),this._updateTrackUI(e),i!==e.value&&this._onValueChange(e)}}get max(){return this._max}set max(t){let e=t==null||isNaN(t)?this._max:t;this._max!==e&&this._updateMax(e)}_max=100;_updateMax(t){let e=this._max;this._max=t,this._isRange?this._updateMaxRange({old:e,new:t}):this._updateMaxNonRange(t),this._onMinMaxOrStepChange()}_updateMaxRange(t){let e=this._getInput(r.END),i=this._getInput(r.START),l=e.value,h=i.value;e.max=t.new,i.max=Math.min(t.new,e.value),e.min=i.value,e._updateWidthInactive(),i._updateWidthInactive(),t.new>t.old?this._onTranslateXChangeBySideEffect(i,e):this._onTranslateXChangeBySideEffect(e,i),l!==e.value&&this._onValueChange(e),h!==i.value&&this._onValueChange(i)}_updateMaxNonRange(t){let e=this._getInput(r.END);if(e){let i=e.value;e.max=t,e._updateThumbUIByValue(),this._updateTrackUI(e),i!==e.value&&this._onValueChange(e)}}get step(){return this._step}set step(t){let e=isNaN(t)?this._step:t;this._step!==e&&this._updateStep(e)}_step=1;_updateStep(t){this._step=t,this._isRange?this._updateStepRange():this._updateStepNonRange(),this._onMinMaxOrStepChange()}_updateStepRange(){let t=this._getInput(r.END),e=this._getInput(r.START),i=t.value,l=e.value,h=e.value;t.min=this._min,e.max=this._max,t.step=this._step,e.step=this._step,this._platform.SAFARI&&(t.value=t.value,e.value=e.value),t.min=Math.max(this._min,e.value),e.max=Math.min(this._max,t.value),e._updateWidthInactive(),t._updateWidthInactive(),t.value<h?this._onTranslateXChangeBySideEffect(e,t):this._onTranslateXChangeBySideEffect(t,e),i!==t.value&&this._onValueChange(t),l!==e.value&&this._onValueChange(e)}_updateStepNonRange(){let t=this._getInput(r.END);if(t){let e=t.value;t.step=this._step,this._platform.SAFARI&&(t.value=t.value),t._updateThumbUIByValue(),e!==t.value&&this._onValueChange(t)}}displayWith=t=>`${t}`;_tickMarks;_noopAnimations=Zt();_resizeObserver=null;_cachedWidth;_cachedLeft;_rippleRadius=24;startValueIndicatorText="";endValueIndicatorText="";_endThumbTransform;_startThumbTransform;_isRange=!1;_isRtl=Q(()=>this._dir?.valueSignal()==="rtl");_hasViewInitialized=!1;_tickMarkTrackWidth=0;_hasAnimation=!1;_resizeTimer=null;_platform=d(j);constructor(){d(qt).load(Gt);let t=this._isRtl();yt(()=>{let e=this._isRtl();e!==t&&(t=e,this._isRange?this._onDirChangeRange():this._onDirChangeNonRange(),this._updateTickMarkUI())})}_knobRadius=8;_inputPadding;ngAfterViewInit(){this._platform.isBrowser&&this._updateDimensions();let t=this._getInput(r.END),e=this._getInput(r.START);this._isRange=!!t&&!!e,this._cdr.detectChanges();let i=this._getThumb(r.END);this._rippleRadius=i._ripple.radius,this._inputPadding=this._rippleRadius-this._knobRadius,this._isRange?this._initUIRange(t,e):this._initUINonRange(t),this._updateTrackUI(t),this._updateTickMarkUI(),this._updateTickMarkTrackUI(),this._observeHostResize(),this._cdr.detectChanges()}_initUINonRange(t){t.initProps(),t.initUI(),this._updateValueIndicatorUI(t),this._hasViewInitialized=!0,t._updateThumbUIByValue()}_initUIRange(t,e){t.initProps(),t.initUI(),e.initProps(),e.initUI(),t._updateMinMax(),e._updateMinMax(),t._updateStaticStyles(),e._updateStaticStyles(),this._updateValueIndicatorUIs(),this._hasViewInitialized=!0,t._updateThumbUIByValue(),e._updateThumbUIByValue()}ngOnDestroy(){this._resizeObserver?.disconnect(),this._resizeObserver=null}_onDirChangeRange(){let t=this._getInput(r.END),e=this._getInput(r.START);t._setIsLeftThumb(),e._setIsLeftThumb(),t.translateX=t._calcTranslateXByValue(),e.translateX=e._calcTranslateXByValue(),t._updateStaticStyles(),e._updateStaticStyles(),t._updateWidthInactive(),e._updateWidthInactive(),t._updateThumbUIByValue(),e._updateThumbUIByValue()}_onDirChangeNonRange(){this._getInput(r.END)._updateThumbUIByValue()}_observeHostResize(){typeof ResizeObserver>"u"||!ResizeObserver||this._ngZone.runOutsideAngular(()=>{this._resizeObserver=new ResizeObserver(()=>{this._isActive()||(this._resizeTimer&&clearTimeout(this._resizeTimer),this._onResize())}),this._resizeObserver.observe(this._elementRef.nativeElement)})}_isActive(){return this._getThumb(r.START)._isActive||this._getThumb(r.END)._isActive}_getValue(t=r.END){let e=this._getInput(t);return e?e.value:this.min}_skipUpdate(){return!!(this._getInput(r.START)?._skipUIUpdate||this._getInput(r.END)?._skipUIUpdate)}_updateDimensions(){this._cachedWidth=this._elementRef.nativeElement.offsetWidth,this._cachedLeft=this._elementRef.nativeElement.getBoundingClientRect().left}_setTrackActiveStyles(t){let e=this._trackActive.nativeElement.style;e.left=t.left,e.right=t.right,e.transformOrigin=t.transformOrigin,e.transform=t.transform}_calcTickMarkTransform(t){let e=t*(this._tickMarkTrackWidth/(this._tickMarks.length-1));return`translateX(${this._isRtl()?this._cachedWidth-6-e:e}px)`}_onTranslateXChange(t){this._hasViewInitialized&&(this._updateThumbUI(t),this._updateTrackUI(t),this._updateOverlappingThumbUI(t))}_onTranslateXChangeBySideEffect(t,e){this._hasViewInitialized&&(t._updateThumbUIByValue(),e._updateThumbUIByValue())}_onValueChange(t){this._hasViewInitialized&&(this._updateValueIndicatorUI(t),this._updateTickMarkUI(),this._cdr.detectChanges())}_onMinMaxOrStepChange(){this._hasViewInitialized&&(this._updateTickMarkUI(),this._updateTickMarkTrackUI(),this._cdr.markForCheck())}_onResize(){if(this._hasViewInitialized){if(this._updateDimensions(),this._isRange){let t=this._getInput(r.END),e=this._getInput(r.START);t._updateThumbUIByValue(),e._updateThumbUIByValue(),t._updateStaticStyles(),e._updateStaticStyles(),t._updateMinMax(),e._updateMinMax(),t._updateWidthInactive(),e._updateWidthInactive()}else{let t=this._getInput(r.END);t&&t._updateThumbUIByValue()}this._updateTickMarkUI(),this._updateTickMarkTrackUI(),this._cdr.detectChanges()}}_thumbsOverlap=!1;_areThumbsOverlapping(){let t=this._getInput(r.START),e=this._getInput(r.END);return!t||!e?!1:e.translateX-t.translateX<20}_updateOverlappingThumbClassNames(t){let e=t.getSibling(),i=this._getThumb(t.thumbPosition);this._getThumb(e.thumbPosition)._hostElement.classList.remove("mdc-slider__thumb--top"),i._hostElement.classList.toggle("mdc-slider__thumb--top",this._thumbsOverlap)}_updateOverlappingThumbUI(t){!this._isRange||this._skipUpdate()||this._thumbsOverlap!==this._areThumbsOverlapping()&&(this._thumbsOverlap=!this._thumbsOverlap,this._updateOverlappingThumbClassNames(t))}_updateThumbUI(t){if(this._skipUpdate())return;let e=this._getThumb(t.thumbPosition===r.END?r.END:r.START);e._hostElement.style.transform=`translateX(${t.translateX}px)`}_updateValueIndicatorUI(t){if(this._skipUpdate())return;let e=this.displayWith(t.value);if(this._hasViewInitialized?t._valuetext.set(e):t._hostElement.setAttribute("aria-valuetext",e),this.discrete){t.thumbPosition===r.START?this.startValueIndicatorText=e:this.endValueIndicatorText=e;let i=this._getThumb(t.thumbPosition);e.length<3?i._hostElement.classList.add("mdc-slider__thumb--short-value"):i._hostElement.classList.remove("mdc-slider__thumb--short-value")}}_updateValueIndicatorUIs(){let t=this._getInput(r.END),e=this._getInput(r.START);t&&this._updateValueIndicatorUI(t),e&&this._updateValueIndicatorUI(e)}_updateTickMarkTrackUI(){if(!this.showTickMarks||this._skipUpdate())return;let t=this._step&&this._step>0?this._step:1,e=(Math.floor(this.max/t)*t-this.min)/(this.max-this.min);this._tickMarkTrackWidth=(this._cachedWidth-6)*e}_updateTrackUI(t){this._skipUpdate()||(this._isRange?this._updateTrackUIRange(t):this._updateTrackUINonRange(t))}_updateTrackUIRange(t){let e=t.getSibling();if(!e||!this._cachedWidth)return;let i=Math.abs(e.translateX-t.translateX)/this._cachedWidth;t._isLeftThumb&&this._cachedWidth?this._setTrackActiveStyles({left:"auto",right:`${this._cachedWidth-e.translateX}px`,transformOrigin:"right",transform:`scaleX(${i})`}):this._setTrackActiveStyles({left:`${e.translateX}px`,right:"auto",transformOrigin:"left",transform:`scaleX(${i})`})}_updateTrackUINonRange(t){this._isRtl()?this._setTrackActiveStyles({left:"auto",right:"0px",transformOrigin:"right",transform:`scaleX(${1-t.fillPercentage})`}):this._setTrackActiveStyles({left:"0px",right:"auto",transformOrigin:"left",transform:`scaleX(${t.fillPercentage})`})}_updateTickMarkUI(){if(!this.showTickMarks||this.step===void 0||this.min===void 0||this.max===void 0)return;let t=this.step>0?this.step:1;this._isRange?this._updateTickMarkUIRange(t):this._updateTickMarkUINonRange(t)}_updateTickMarkUINonRange(t){let e=this._getValue(),i=Math.max(Math.round((e-this.min)/t),0)+1,l=Math.max(Math.round((this.max-e)/t),0)-1;this._isRtl()?i++:l++,this._tickMarks=Array(i).fill(N.ACTIVE).concat(Array(l).fill(N.INACTIVE))}_updateTickMarkUIRange(t){let e=this._getValue(),i=this._getValue(r.START),l=Math.max(Math.round((i-this.min)/t),0),h=Math.max(Math.round((e-i)/t)+1,0),_=Math.max(Math.round((this.max-e)/t),0);this._tickMarks=Array(l).fill(N.INACTIVE).concat(Array(h).fill(N.ACTIVE),Array(_).fill(N.INACTIVE))}_getInput(t){if(t===r.END&&this._input)return this._input;if(this._inputs?.length)return t===r.START?this._inputs.first:this._inputs.last}_getThumb(t){return t===r.END?this._thumbs?.last:this._thumbs?.first}_setTransition(t){this._hasAnimation=!this._platform.IOS&&t&&!this._noopAnimations,this._elementRef.nativeElement.classList.toggle("mat-mdc-slider-with-animation",this._hasAnimation)}_isCursorOnSliderThumb(t,e){let i=e.width/2,l=e.x+i,h=e.y+i,_=t.clientX-l,n=t.clientY-h;return Math.pow(_,2)+Math.pow(n,2)<Math.pow(i,2)}static \u0275fac=function(t){return new(t||a)};static \u0275cmp=Z({type:a,selectors:[["mat-slider"]],contentQueries:function(t,e,i){if(t&1&&Ct(i,ct,5)(i,ut,4),t&2){let l;T(l=I())&&(e._input=l.first),T(l=I())&&(e._inputs=l)}},viewQuery:function(t,e){if(t&1&&tt(se,5)(mt,5),t&2){let i;T(i=I())&&(e._trackActive=i.first),T(i=I())&&(e._thumbs=i)}},hostAttrs:[1,"mat-mdc-slider","mdc-slider"],hostVars:12,hostBindings:function(t,e){t&2&&(z("mat-"+(e.color||"primary")),It("mdc-slider--range",e._isRange)("mdc-slider--disabled",e.disabled)("mdc-slider--discrete",e.discrete)("mdc-slider--tick-marks",e.showTickMarks)("_mat-animation-noopable",e._noopAnimations))},inputs:{disabled:[2,"disabled","disabled",E],discrete:[2,"discrete","discrete",E],showTickMarks:[2,"showTickMarks","showTickMarks",E],min:[2,"min","min",f],color:"color",disableRipple:[2,"disableRipple","disableRipple",E],max:[2,"max","max",f],step:[2,"step","step",f],displayWith:"displayWith"},exportAs:["matSlider"],features:[F([{provide:K,useExisting:a}])],ngContentSelectors:ae,decls:9,vars:5,consts:[["trackActive",""],["tickMarkContainer",""],[1,"mdc-slider__track"],[1,"mdc-slider__track--inactive"],[1,"mdc-slider__track--active"],[1,"mdc-slider__track--active_fill"],[1,"mdc-slider__tick-marks"],[3,"discrete","thumbPosition","valueIndicatorText"],[3,"class","transform"]],template:function(t,e){t&1&&(St(),Tt(0),u(1,"div",2),S(2,"div",3),u(3,"div",4),S(4,"div",5,0),c(),x(6,le,3,1,"div",6),c(),x(7,oe,1,3,"mat-slider-visual-thumb",7),S(8,"mat-slider-visual-thumb",7)),t&2&&(o(6),M(e.showTickMarks?6:-1),o(),M(e._isRange?7:-1),o(),g("discrete",e.discrete)("thumbPosition",2)("valueIndicatorText",e.endValueIndicatorText))},dependencies:[de],styles:[`.mdc-slider__track {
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
`],encapsulation:2})}return a})(),ce={provide:ot,useExisting:st(()=>_t),multi:!0},ue={provide:ot,useExisting:st(()=>pt),multi:!0},_t=(()=>{class a{_ngZone=d(q);_elementRef=d(G);_cdr=d(B);_slider=d(K);_platform=d(j);_listenerCleanups;get value(){return f(this._hostElement.value,0)}set value(t){t===null&&(t=this._getDefaultValue()),t=isNaN(t)?0:t;let e=t+"";if(!this._hasSetInitialValue){this._initialValue=e;return}this._isActive||this._setValue(e)}_setValue(t){this._hostElement.value=t,this._updateThumbUIByValue(),this._slider._onValueChange(this),this._cdr.detectChanges(),this._slider._cdr.markForCheck()}valueChange=new U;dragStart=new U;dragEnd=new U;get translateX(){return this._slider.min>=this._slider.max?(this._translateX=this._tickMarkOffset,this._translateX):(this._translateX===void 0&&(this._translateX=this._calcTranslateXByValue()),this._translateX)}set translateX(t){this._translateX=t}_translateX;thumbPosition=r.END;get min(){return f(this._hostElement.min,0)}set min(t){this._hostElement.min=t+"",this._cdr.detectChanges()}get max(){return f(this._hostElement.max,0)}set max(t){this._hostElement.max=t+"",this._cdr.detectChanges()}get step(){return f(this._hostElement.step,0)}set step(t){this._hostElement.step=t+"",this._cdr.detectChanges()}get disabled(){return E(this._hostElement.disabled)}set disabled(t){this._hostElement.disabled=t,this._cdr.detectChanges(),this._slider.disabled!==this.disabled&&(this._slider.disabled=this.disabled)}get percentage(){return this._slider.min>=this._slider.max?this._slider._isRtl()?1:0:(this.value-this._slider.min)/(this._slider.max-this._slider.min)}get fillPercentage(){return this._slider._cachedWidth?this._translateX===0?0:this.translateX/this._slider._cachedWidth:this._slider._isRtl()?1:0}_hostElement=this._elementRef.nativeElement;_valuetext=J("");_knobRadius=8;_tickMarkOffset=3;_isActive=!1;_isFocused=!1;_setIsFocused(t){this._isFocused=t}_hasSetInitialValue=!1;_initialValue;_formControl;_destroyed=new Rt;_skipUIUpdate=!1;_onChangeFn;_onTouchedFn=()=>{};_isControlInitialized=!1;constructor(){let t=d(it);this._ngZone.runOutsideAngular(()=>{this._listenerCleanups=[t.listen(this._hostElement,"pointerdown",this._onPointerDown.bind(this)),t.listen(this._hostElement,"pointermove",this._onPointerMove.bind(this)),t.listen(this._hostElement,"pointerup",this._onPointerUp.bind(this))]})}ngOnDestroy(){this._listenerCleanups.forEach(t=>t()),this._destroyed.next(),this._destroyed.complete(),this.dragStart.complete(),this.dragEnd.complete()}initProps(){this._updateWidthInactive(),this.disabled!==this._slider.disabled&&(this._slider.disabled=!0),this.step=this._slider.step,this.min=this._slider.min,this.max=this._slider.max,this._initValue()}initUI(){this._updateThumbUIByValue()}_initValue(){this._hasSetInitialValue=!0,this._initialValue===void 0?this.value=this._getDefaultValue():(this._hostElement.value=this._initialValue,this._updateThumbUIByValue(),this._slider._onValueChange(this),this._cdr.detectChanges())}_getDefaultValue(){return this.min}_onBlur(){this._setIsFocused(!1),this._onTouchedFn()}_onFocus(){this._slider._setTransition(!1),this._slider._updateTrackUI(this),this._setIsFocused(!0)}_onChange(){this.valueChange.emit(this.value),this._isActive&&this._updateThumbUIByValue({withAnimation:!0})}_onInput(){this._onChangeFn?.(this.value),(this._slider.step||!this._isActive)&&this._updateThumbUIByValue({withAnimation:!this._isActive}),this._slider._onValueChange(this)}_onNgControlValueChange(){(!this._isActive||!this._isFocused)&&(this._slider._onValueChange(this),this._updateThumbUIByValue()),this._slider.disabled=this._formControl.disabled}_onPointerDown(t){if(!(this.disabled||t.button!==0)){if(this._platform.IOS){let e=this._slider._isCursorOnSliderThumb(t,this._slider._getThumb(this.thumbPosition)._hostElement.getBoundingClientRect());this._isActive=e,this._updateWidthActive(),this._slider._updateDimensions();return}this._isActive=!0,this._setIsFocused(!0),this._updateWidthActive(),this._slider._updateDimensions(),this._slider.step||this._updateThumbUIByPointerEvent(t,{withAnimation:!0}),this.disabled||(this._handleValueCorrection(t),this.dragStart.emit({source:this,parent:this._slider,value:this.value}))}}_handleValueCorrection(t){this._skipUIUpdate=!0,setTimeout(()=>{this._skipUIUpdate=!1,this._fixValue(t)},0)}_fixValue(t){let e=t.clientX-this._slider._cachedLeft,i=this._slider._cachedWidth,l=this._slider.step===0?1:this._slider.step,h=Math.floor((this._slider.max-this._slider.min)/l),_=this._slider._isRtl()?1-e/i:e/i,n=Math.round(_*h)/h*(this._slider.max-this._slider.min)+this._slider.min,p=Math.round(n/l)*l;if(p===this.value){this._slider._onValueChange(this),this._slider.step>0?this._updateThumbUIByValue():this._updateThumbUIByPointerEvent(t,{withAnimation:this._slider._hasAnimation});return}this.value=p,this.valueChange.emit(this.value),this._onChangeFn?.(this.value),this._slider._onValueChange(this),this._slider.step>0?this._updateThumbUIByValue():this._updateThumbUIByPointerEvent(t,{withAnimation:this._slider._hasAnimation})}_onPointerMove(t){!this._slider.step&&this._isActive&&this._updateThumbUIByPointerEvent(t)}_onPointerUp(){this._isActive&&(this._isActive=!1,this._platform.SAFARI&&this._setIsFocused(!1),this.dragEnd.emit({source:this,parent:this._slider,value:this.value}),setTimeout(()=>this._updateWidthInactive(),this._platform.IOS?10:0))}_clamp(t){let e=this._tickMarkOffset,i=this._slider._cachedWidth-this._tickMarkOffset;return Math.max(Math.min(t,i),e)}_calcTranslateXByValue(){return this._slider._isRtl()?(1-this.percentage)*(this._slider._cachedWidth-this._tickMarkOffset*2)+this._tickMarkOffset:this.percentage*(this._slider._cachedWidth-this._tickMarkOffset*2)+this._tickMarkOffset}_calcTranslateXByPointerEvent(t){return t.clientX-this._slider._cachedLeft}_updateWidthActive(){}_updateWidthInactive(){this._hostElement.style.padding=`0 ${this._slider._inputPadding}px`,this._hostElement.style.width=`calc(100% + ${this._slider._inputPadding-this._tickMarkOffset*2}px)`,this._hostElement.style.left=`-${this._slider._rippleRadius-this._tickMarkOffset}px`}_updateThumbUIByValue(t){this.translateX=this._clamp(this._calcTranslateXByValue()),this._updateThumbUI(t)}_updateThumbUIByPointerEvent(t,e){this.translateX=this._clamp(this._calcTranslateXByPointerEvent(t)),this._updateThumbUI(e)}_updateThumbUI(t){this._slider._setTransition(!!t?.withAnimation),this._slider._onTranslateXChange(this)}writeValue(t){(this._isControlInitialized||t!==null)&&(this.value=t)}registerOnChange(t){this._onChangeFn=t,this._isControlInitialized=!0}registerOnTouched(t){this._onTouchedFn=t}setDisabledState(t){this.disabled=t}focus(){this._hostElement.focus()}blur(){this._hostElement.blur()}static \u0275fac=function(t){return new(t||a)};static \u0275dir=et({type:a,selectors:[["input","matSliderThumb",""]],hostAttrs:["type","range",1,"mdc-slider__input"],hostVars:1,hostBindings:function(t,e){t&1&&y("change",function(){return e._onChange()})("input",function(){return e._onInput()})("blur",function(){return e._onBlur()})("focus",function(){return e._onFocus()}),t&2&&C("aria-valuetext",e._valuetext())},inputs:{value:[2,"value","value",f]},outputs:{valueChange:"valueChange",dragStart:"dragStart",dragEnd:"dragEnd"},exportAs:["matSliderThumb"],features:[F([ce,{provide:ct,useExisting:a}])]})}return a})(),pt=(()=>{class a extends _t{_cdr=d(B);getSibling(){return this._sibling||(this._sibling=this._slider._getInput(this._isEndThumb?r.START:r.END)),this._sibling}_sibling;getMinPos(){let t=this.getSibling();return!this._isLeftThumb&&t?t.translateX:this._tickMarkOffset}getMaxPos(){let t=this.getSibling();return this._isLeftThumb&&t?t.translateX:this._slider._cachedWidth-this._tickMarkOffset}_setIsLeftThumb(){this._isLeftThumb=this._isEndThumb&&this._slider._isRtl()||!this._isEndThumb&&!this._slider._isRtl()}_isLeftThumb=!1;_isEndThumb=!1;constructor(){super(),this._isEndThumb=this._hostElement.hasAttribute("matSliderEndThumb"),this._setIsLeftThumb(),this.thumbPosition=this._isEndThumb?r.END:r.START}_getDefaultValue(){return this._isEndThumb&&this._slider._isRange?this.max:this.min}_onInput(){super._onInput(),this._updateSibling(),this._isActive||this._updateWidthInactive()}_onNgControlValueChange(){super._onNgControlValueChange(),this.getSibling()?._updateMinMax()}_onPointerDown(t){this.disabled||t.button!==0||(this._sibling&&(this._sibling._updateWidthActive(),this._sibling._hostElement.classList.add("mat-mdc-slider-input-no-pointer-events")),super._onPointerDown(t))}_onPointerUp(){super._onPointerUp(),this._sibling&&setTimeout(()=>{this._sibling._updateWidthInactive(),this._sibling._hostElement.classList.remove("mat-mdc-slider-input-no-pointer-events")})}_onPointerMove(t){super._onPointerMove(t),!this._slider.step&&this._isActive&&this._updateSibling()}_fixValue(t){super._fixValue(t),this._sibling?._updateMinMax()}_clamp(t){return Math.max(Math.min(t,this.getMaxPos()),this.getMinPos())}_updateMinMax(){let t=this.getSibling();t&&(this._isEndThumb?(this.min=Math.max(this._slider.min,t.value),this.max=this._slider.max):(this.min=this._slider.min,this.max=Math.min(this._slider.max,t.value)))}_updateWidthActive(){let t=this._slider._rippleRadius*2-this._slider._inputPadding*2,e=(this._slider._cachedWidth+this._slider._inputPadding-t-this._tickMarkOffset*2)*(this._slider.min<this._slider.max?(this.max-this.min)/(this._slider.max-this._slider.min):1)+t;this._hostElement.style.width=`${e}px`,this._hostElement.style.padding=`0 ${this._slider._inputPadding}px`}_updateWidthInactive(){let t=this.getSibling();if(!t)return;let e=this._slider._cachedWidth-this._tickMarkOffset*2,i=this._isEndThumb?this.value-(this.value-t.value)/2:this.value+(t.value-this.value)/2,l=this._isEndThumb?(this.max-i)/(this._slider.max-this._slider.min):(i-this.min)/(this._slider.max-this._slider.min),h=this._slider.min<this._slider.max?l:1,_=this._slider._rippleRadius;h===1?_=48:h===0&&(_=0);let n=e*h+_;this._hostElement.style.width=`${n}px`,this._hostElement.style.padding="0px",this._isLeftThumb?(this._hostElement.style.left=`-${this._slider._rippleRadius-this._tickMarkOffset}px`,this._hostElement.style.right="auto"):(this._hostElement.style.left="auto",this._hostElement.style.right=`-${this._slider._rippleRadius-this._tickMarkOffset}px`)}_updateStaticStyles(){this._hostElement.classList.toggle("mat-slider__right-input",!this._isLeftThumb)}_updateSibling(){let t=this.getSibling();t&&(t._updateMinMax(),this._isActive?t._updateWidthActive():t._updateWidthInactive())}writeValue(t){(this._isControlInitialized||t!==null)&&(this.value=t,this._updateWidthInactive(),this._updateSibling())}_setValue(t){super._setValue(t),this._updateWidthInactive(),this._updateSibling()}static \u0275fac=function(t){return new(t||a)};static \u0275dir=et({type:a,selectors:[["input","matSliderStartThumb",""],["input","matSliderEndThumb",""]],exportAs:["matSliderRangeThumb"],features:[F([ue,{provide:ut,useExisting:a}]),wt]})}return a})(),me=(()=>{class a{static \u0275fac=function(t){return new(t||a)};static \u0275mod=xt({type:a});static \u0275inj=Mt({imports:[Wt,Xt]})}return a})(),gt=(a,s)=>s.id;function _e(a,s){a&1&&S(0,"app-form-flow",1),a&2&&g("loading",!0)}function pe(a,s){if(a&1){let t=rt();u(0,"div",7)(1,"h4"),w(2),b(3,"i18n"),c(),u(4,"span",8),w(5),c()(),u(6,"div",9)(7,"mat-slider",10)(8,"input",11),b(9,"i18n"),$(),y("ngModelChange",function(e){A(t);let i=m(5);return V(i.onAgeMinChange(e))}),c(),u(10,"input",12),b(11,"i18n"),$(),y("ngModelChange",function(e){A(t);let i=m(5);return V(i.onAgeMaxChange(e))}),c()()(),u(12,"div",7)(13,"h4"),w(14),b(15,"i18n"),c(),u(16,"span",8),w(17),c()(),u(18,"div",9)(19,"mat-slider",10)(20,"input",11),b(21,"i18n"),$(),y("ngModelChange",function(e){A(t);let i=m(5);return V(i.onHeightMinChange(e))}),c(),u(22,"input",12),b(23,"i18n"),$(),y("ngModelChange",function(e){A(t);let i=m(5);return V(i.onHeightMaxChange(e))}),c()()()}if(a&2){let t=m(5);o(2),O(v(3,20,"age.range")),o(3),nt("",t.filterDraft.ageMin," - ",t.filterDraft.ageMax),o(2),g("min",t.minAgeBound)("max",t.maxAgeBound)("step",1),o(),g("ngModel",t.filterDraft.ageMin),C("aria-label",v(9,22,"age.range")+" min"),H(),o(2),g("ngModel",t.filterDraft.ageMax),C("aria-label",v(11,24,"age.range")+" max"),H(),o(4),O(v(15,26,"height.range.cm")),o(3),nt("",t.filterDraft.heightMinCm," - ",t.filterDraft.heightMaxCm),o(2),g("min",t.minHeightBoundCm)("max",t.maxHeightBoundCm)("step",1),o(),g("ngModel",t.filterDraft.heightMinCm),C("aria-label",v(21,28,"height.range.cm")+" min"),H(),o(2),g("ngModel",t.filterDraft.heightMaxCm),C("aria-label",v(23,30,"height.range.cm")+" max"),H()}}function ge(a,s){if(a&1){let t=rt();u(0,"div",6)(1,"span"),w(2),b(3,"i18n"),c(),u(4,"app-menu",13),y("itemSelect",function(e){A(t);let i=m(5);return V(i.onGameFilterMenuSelect(e))}),c()()}if(a&2){let t=s.$implicit,e=m(5).menus[t];o(2),O(v(3,6,e.title)),o(2),g("title",e.title)("filterable",e.searchable)("trigger",e.trigger)("model",e.model),C("data-guide-control","home-filter-"+t)}}function fe(a,s){if(a&1&&(u(0,"section")(1,"div",5)(2,"h3"),w(3),b(4,"i18n"),c()(),x(5,pe,24,32),W(6,ge,5,8,"div",6,Et),c()),a&2){let t=s.$implicit;z(at("game-filter-group game-filter-group-",t.id)),C("data-guide-field",t.id==="basics"?"home-filter-basics":null),o(3),O(v(4,6,t.id)),o(2),M(t.id==="basics"?5:-1),o(),X(t.kinds)}}function be(a,s){if(a&1&&(u(0,"div"),W(1,fe,8,8,"section",4,gt),c()),a&2){let t=s.$implicit;z(at("game-filter-layout-col game-filter-layout-col-",t.id)),o(),X(t.sections)}}function ve(a,s){if(a&1&&(u(0,"div",2)(1,"div",3),W(2,be,3,3,"div",4,gt),c()()),a&2){let t=m(2);o(2),X(t.columns)}}function ke(a,s){if(a&1&&(u(0,"app-popup",0),x(1,_e,1,1,"app-form-flow",1)(2,ve,4,0,"div",2),c()),a&2){let t=m();g("model",t.gameFilterPopupModel())("zIndex",t.gameFilterPopupZIndex),o(),M(t.preparing()?1:2)}}var xe=class Y{context=null;saving=bt(!1);closed=new U;filterDraft;preparing=J(!0);cancelPreparation=null;explanationGuide=d(Ot);unregisterExplanationContext=null;cachedProfileFieldMenus=null;menus={};get profileFieldMenus(){return this.cachedProfileFieldMenus??=new Map(Kt.convert(null,{imageEditor:"external",showHeader:!1,showSave:!1}).steps.flatMap(s=>s.controls??[]).filter(s=>s.kind==="menu").map(s=>[s.id,s.config]))}ngAfterViewInit(){this.cancelPreparation=At(()=>{this.context&&this.prepareMenus(),this.preparing.set(!1),this.cancelPreparation=null})}ngOnDestroy(){this.cancelPreparation?.(),this.unregisterExplanationContext?.(),this.unregisterExplanationContext=null}profileFieldIds={interests:"interests",values:"values",physiques:"physique",languages:"languages",genders:"gender",smoking:"smoking",drinking:"drinking",workout:"workout",pets:"pets",familyPlans:"familyPlans",children:"children",loveStyles:"loveStyle",communicationStyles:"communicationStyle",sexualOrientations:"sexualOrientation",religions:"religion"};columns=[{id:"basics",sections:[{id:"basics",kinds:["horoscopes","languages"]},{id:"beliefs",kinds:["values","religions"]}]},{id:"lifestyle",sections:[{id:"lifestyle",kinds:["interests","physiques","smoking","drinking","workout","pets"]}]},{id:"relationships",sections:[{id:"relationships",kinds:["genders","traitLabels","familyPlans","children","loveStyles","communicationStyles","sexualOrientations"]}]}];ngOnChanges(s){s.context&&(this.context?this.unregisterExplanationContext??=this.explanationGuide.registerContext("home.filters"):(this.unregisterExplanationContext?.(),this.unregisterExplanationContext=null),this.context&&(this.filterDraft=Jt(this.context.filter),this.preparing()||this.prepareMenus()))}onEscapePressed(s){s.defaultPrevented||(s.preventDefault(),s.stopPropagation(),this.requestClose())}minAgeBound=18;maxAgeBound=120;minHeightBoundCm=40;maxHeightBoundCm=250;gameFilterPopupModel=Q(()=>({title:"game.filters",ariaLabel:"home.filters.aria",closeAriaLabel:"close.filter.popup",size:"wide",height:"full",headerTone:"accent",bodyLayout:"fill",backdropTone:"dim",closeOnBackdrop:!this.saving(),headerControls:this.gameFilterPopupHeaderControls(),onClose:s=>this.requestClose(s),onMenuSelect:s=>this.onGameFilterMenuSelect(s.itemSelect)}));gameFilterPopupZIndex=10020;gameFilterPopupHeaderControls(){return[{kind:"menu",id:"game-filter-actions",menuKind:"inline",items:this.gameFilterPopupActionItems(),panelAlign:"end",closeOnSelect:!1}]}gameFilterPopupActionItems(){return[{id:"game-filter-apply",icon:"check",kind:"action",palette:"green",disabled:this.saving()||this.preparing(),ariaLabel:this.saving()?"saving.filters":"apply.filters",progress:this.saving()?{state:"loading",shape:"circle"}:null,context:{kind:"apply"}}]}titles={interests:"interest",values:"values",physiques:"physique",languages:"profile.languages",genders:"gender",horoscopes:"profile.horoscope",traitLabels:"top.trait",smoking:"smoking",drinking:"drinking",workout:"workout",pets:"pets",familyPlans:"family.plans",children:"children",loveStyles:"love.style",communicationStyles:"communication.style",sexualOrientations:"sexual.orientation",religions:"religion"};prepareMenus(){for(let s of Object.keys(this.titles)){let t=this.titles[s];this.menus[s]={title:t,searchable:s==="languages"||s==="interests"||s==="values",trigger:P(R(R(P(R({},this.profileFieldMenus.get(this.profileFieldIds[s]??"")?.trigger),{label:void 0}),s==="horoscopes"?{icon:"brightness_5",palette:"gold"}:{}),s==="traitLabels"?{icon:"stars",palette:"pink"}:{}),{layout:"field",ariaLabel:t}),model:this.filterMenuModel(s)}}}filterMenuModel(s){let t=this.profileFieldMenus.get(this.profileFieldIds[s]??""),e=t?.model?.groups??[{id:`game-filter-${s}`,label:this.titles[s],items:t?.items??[]}];if(s==="horoscopes"?e=[{id:"horoscopes",items:Object.entries(lt.profileHoroscopeMetaBySign).map(([n,p])=>P(R({id:n,value:n},p),{iconKind:"text",surface:"tinted"}))}]:s==="traitLabels"&&(e=[{id:"traits",items:lt.personalityTraitCatalog.map(n=>({id:n.id,value:n.label,label:n.labelKey,icon:n.icon,surface:"tinted",palette:Yt("trait",n.label).menuPalette}))}]),s==="languages"){let n=e.flatMap(p=>p.items??[]);e=[{id:"languages-a-h",label:"A\u2013H"},{id:"languages-i-z",label:"I\u2013Z"}].map((p,D)=>P(R({},p),{icon:"language",palette:t?.trigger?.palette,items:n.filter(k=>`${k.value}`.toLowerCase()<"i"==(D===0)).sort((k,ft)=>`${k.value}`.localeCompare(`${ft.value}`))}))}let i=new Set(this.filterDraft[s].map(n=>n.trim().toLowerCase())),l=new Set,h=n=>{let p=`${n.value??n.id}`,D=p.trim().toLowerCase();l.add(D);let k=i.has(D);return{label:n.label,icon:n.icon,iconKind:n.iconKind,palette:n.palette,surface:n.surface,togglePalette:n.togglePalette,id:`game-filter-${s}-${n.id}`,value:p,kind:"checkbox",checked:k,active:k,removable:k,disabled:!1,closeOnSelect:!1,context:{kind:s,value:p}}},_=e.map(n=>P(R({},n),{headerActions:void 0,items:(n.items??[]).map(h)}));for(let n of this.filterDraft[s])l.has(n.trim().toLowerCase())||_[0].items.push(h({id:n,value:n,label:n}));return{layout:"tabs",maxSelected:null,groups:_,summary:{emptyLabel:"any",maxLabels:2,counter:"overflow"}}}onGameFilterMenuSelect(s){let t=s.context;if(!t)return;if(t.kind==="apply"){this.apply();return}let e=`${s.value??t.value}`.trim();if(e){if(s.action==="remove"){this.removeFilterMenuValue(t.kind,e,s.sourceEvent);return}this.toggleGameFilterMenuValue(t.kind,e)}}requestClose(s){s?.stopPropagation(),!this.saving()&&this.closed.emit(null)}apply(){this.saving()||this.preparing()||this.closed.emit(Qt(this.filterDraft))}updateSelection(s,t){this.filterDraft[s]=t,this.menus[s].model=this.filterMenuModel(s)}toggleGameFilterMenuValue(s,t){this.updateSelection(s,this.toggleArraySelection(this.filterDraft[s],t))}removeFilterMenuValue(s,t,e){e?.stopPropagation(),this.updateSelection(s,this.filterDraft[s].filter(i=>i.trim().toLowerCase()!==t.trim().toLowerCase()))}onAgeMinChange(s){this.filterDraft.ageMin=Number(s),this.filterDraft.ageMin>this.filterDraft.ageMax&&(this.filterDraft.ageMax=this.filterDraft.ageMin)}onAgeMaxChange(s){this.filterDraft.ageMax=Number(s),this.filterDraft.ageMax<this.filterDraft.ageMin&&(this.filterDraft.ageMin=this.filterDraft.ageMax)}onHeightMinChange(s){this.filterDraft.heightMinCm=Number(s),this.filterDraft.heightMinCm>this.filterDraft.heightMaxCm&&(this.filterDraft.heightMaxCm=this.filterDraft.heightMinCm)}onHeightMaxChange(s){this.filterDraft.heightMaxCm=Number(s),this.filterDraft.heightMaxCm<this.filterDraft.heightMinCm&&(this.filterDraft.heightMinCm=this.filterDraft.heightMaxCm)}toggleArraySelection(s,t){let e=t.trim().toLowerCase();return s.some(i=>i.trim().toLowerCase()===e)?s.filter(i=>i.trim().toLowerCase()!==e):[...s,t]}static \u0275fac=function(s){return new(s||Y)};static \u0275cmp=Z({type:Y,selectors:[["app-home-game-filter-popup"]],hostBindings:function(s,t){s&1&&y("keydown.escape",function(e){return t.onEscapePressed(e)},kt)},inputs:{context:"context",saving:[1,"saving"]},outputs:{closed:"closed"},features:[vt],decls:1,vars:1,consts:[[3,"model","zIndex"],[3,"loading"],[1,"game-filter-body"],[1,"game-filter-layout-columns"],[3,"class"],[1,"game-filter-group-head"],[1,"game-filter-menu-field"],[1,"game-filter-section-head"],[1,"game-filter-value-badge"],[1,"game-filter-slider-wrap"],[3,"min","max","step"],["matSliderStartThumb","",3,"ngModelChange","ngModel"],["matSliderEndThumb","",3,"ngModelChange","ngModel"],["kind","select",1,"game-filter-menu",3,"itemSelect","title","filterable","trigger","model"]],template:function(s,t){s&1&&x(0,ke,3,3,"app-popup",0),s&2&&M(t.context?0:-1)},dependencies:[Vt,jt,Dt,Ut,Bt,Ft,me,he,pt,Lt,zt],styles:["[_nghost-%COMP%]{display:contents}.game-filter-body[_ngcontent-%COMP%]{position:relative;flex:1 1 auto;min-height:0;width:100%;height:100%;box-sizing:border-box;display:grid;overflow:auto;padding:.4rem;grid-template-columns:1fr;gap:.72rem;align-items:start}.game-filter-layout-columns[_ngcontent-%COMP%]{grid-column:1/-1;display:grid;grid-template-columns:1fr;gap:.72rem;align-items:start}.game-filter-layout-col[_ngcontent-%COMP%]{min-width:0;display:grid;gap:.72rem;align-content:start}.game-filter-group[_ngcontent-%COMP%]{border:1px solid rgba(105,126,156,.24);border-radius:14px;background:linear-gradient(180deg,#f8fbff,#edf4ff);padding:.62rem;display:grid;gap:.48rem}.game-filter-group-head[_ngcontent-%COMP%]{display:flex;align-items:center;justify-content:space-between;padding-bottom:.22rem;border-bottom:1px solid rgba(74,102,139,.22)}.game-filter-group-head[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{margin:0;font-size:.84rem;letter-spacing:.01em;color:#20385c}.game-filter-group-basics[_ngcontent-%COMP%]{background:linear-gradient(180deg,#f2f7ff,#e8f0fb);border-color:#3a6ca847}.game-filter-group-basics[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]{border-bottom-color:#3a6ca83d}.game-filter-group-basics[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{color:#214772}.game-filter-group-beliefs[_ngcontent-%COMP%]{background:linear-gradient(180deg,#f4f1ff,#ebe6fb);border-color:#6254a347}.game-filter-group-beliefs[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]{border-bottom-color:#6254a33d}.game-filter-group-beliefs[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{color:#4f438b}.game-filter-group-lifestyle[_ngcontent-%COMP%]{background:linear-gradient(180deg,#eef8f3,#e4f2ea);border-color:#317c5247}.game-filter-group-lifestyle[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]{border-bottom-color:#317c523d}.game-filter-group-lifestyle[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{color:#2f6f45}.game-filter-group-relationships[_ngcontent-%COMP%]{background:linear-gradient(180deg,#fff4ee,#f7e9df);border-color:#a05a3347;grid-template-columns:1fr;align-content:start}.game-filter-group-relationships[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]{border-bottom-color:#a05a333d;grid-column:1/-1}.game-filter-group-relationships[_ngcontent-%COMP%]   .game-filter-group-head[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{color:#7d4e33}.game-filter-section-head[_ngcontent-%COMP%]{display:flex;align-items:center;justify-content:space-between;gap:.4rem}.game-filter-section-head[_ngcontent-%COMP%]   h4[_ngcontent-%COMP%]{margin:0;font-size:.82rem;color:#213b5f}.game-filter-value-badge[_ngcontent-%COMP%]{border:1px solid rgba(39,73,114,.22);border-radius:999px;background:linear-gradient(180deg,#f0f6ff,#e6eefb);color:#22436a;font-size:.74rem;font-weight:800;line-height:1;padding:.26rem .5rem;white-space:nowrap}.game-filter-slider-wrap[_ngcontent-%COMP%]{display:grid;gap:.44rem;padding:0 2rem;overflow:hidden}.game-filter-slider-wrap[_ngcontent-%COMP%]   mat-slider[_ngcontent-%COMP%]{width:100%}.game-filter-group-basics[_ngcontent-%COMP%]   .game-filter-slider-wrap[_ngcontent-%COMP%]   mat-slider[_ngcontent-%COMP%]{--%NS%mdc-slider-active-track-color: #2f6fbe;--%NS%mdc-slider-inactive-track-color: rgba(57, 88, 130, .36);--%NS%mdc-slider-handle-color: #1463be;--%NS%mdc-slider-focus-handle-color: #1463be;--%NS%mdc-slider-hover-handle-color: #1463be;--%NS%mdc-slider-pressed-handle-color: #0f5bac}[_nghost-%COMP%]     .game-filter-slider-wrap .mdc-slider__thumb:before, [_nghost-%COMP%]     .game-filter-slider-wrap .mdc-slider__thumb:after{display:none}[_nghost-%COMP%]     .game-filter-group-basics .game-filter-slider-wrap .mdc-slider__track--inactive{background-color:#3958825c!important;opacity:1}[_nghost-%COMP%]     .game-filter-group-basics .game-filter-slider-wrap .mdc-slider__track--active_fill{border-color:#2f6fbe!important}.game-filter-menu-field[_ngcontent-%COMP%]{min-width:0;display:grid;gap:.24rem}.game-filter-menu-field[_ngcontent-%COMP%] > span[_ngcontent-%COMP%]{min-width:0;color:#213b5f;font-size:.76rem;font-weight:700;line-height:1.1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.game-filter-menu[_ngcontent-%COMP%]{display:block;width:100%;min-width:0}.game-filter-layout-columns[_ngcontent-%COMP%]{grid-template-columns:minmax(0,1.05fr) minmax(0,1fr) minmax(0,1fr);align-items:stretch}.game-filter-layout-col[_ngcontent-%COMP%]{align-content:stretch}.game-filter-layout-col-lifestyle[_ngcontent-%COMP%] > .game-filter-group-lifestyle[_ngcontent-%COMP%], .game-filter-layout-col-relationships[_ngcontent-%COMP%] > .game-filter-group-relationships[_ngcontent-%COMP%], .game-filter-layout-col-basics[_ngcontent-%COMP%] > .game-filter-group-beliefs[_ngcontent-%COMP%]{height:100%}.game-filter-layout-col-relationships[_ngcontent-%COMP%] > .game-filter-group-relationships[_ngcontent-%COMP%]{display:flex;flex-direction:column}.game-filter-layout-col-relationships[_ngcontent-%COMP%]   .game-filter-menu-field[_ngcontent-%COMP%]{flex:1 1 0;min-height:0}@media(max-width:760px){.game-filter-body[_ngcontent-%COMP%]{padding:.4rem .4rem calc(.75rem + env(safe-area-inset-bottom));max-height:none;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}.game-filter-layout-columns[_ngcontent-%COMP%]{grid-template-columns:1fr;padding-bottom:calc(.5rem + env(safe-area-inset-bottom))}.game-filter-layout-col[_ngcontent-%COMP%]{align-content:start}.game-filter-layout-col-lifestyle[_ngcontent-%COMP%] > .game-filter-group-lifestyle[_ngcontent-%COMP%], .game-filter-layout-col-relationships[_ngcontent-%COMP%] > .game-filter-group-relationships[_ngcontent-%COMP%], .game-filter-layout-col-basics[_ngcontent-%COMP%] > .game-filter-group-beliefs[_ngcontent-%COMP%]{height:auto}.game-filter-layout-col-relationships[_ngcontent-%COMP%] > .game-filter-group-relationships[_ngcontent-%COMP%]{display:grid;flex-direction:initial}.game-filter-layout-col-relationships[_ngcontent-%COMP%]   .game-filter-menu-field[_ngcontent-%COMP%]{flex:initial}}"]})};export{xe as HomeGameFilterPopupComponent};
