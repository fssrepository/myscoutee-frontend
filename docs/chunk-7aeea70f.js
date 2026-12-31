import{bv as Xt,h as te,cd as V,bg as Lt,aZ as It,a4 as it,a1 as J,bO as _,X as n,b3 as S,u as bt,N as gt,aF as T,b4 as A,ah as ee,a9 as qt,d9 as ne,cf as oe,A as Q,aH as tt,cT as ie,o as E,aG as ae,z as re,d8 as U,l as o,cW as a,ay as c,aX as P,_ as B,bj as d,aS as b,cR as Y,bi as W,cq as At,cw as Et,cr as et,F as se,k as H,b9 as X,dn as Z,bT as Tt,cO as le,aV as Ut,an as Dt,df as $t,aa as L,ch as ht,b7 as F,L as v,d4 as x,dl as D,cH as z,ao as K,c5 as R,dd as at,cu as ft,cy as vt,b0 as nt,aW as xt,aT as yt,d3 as wt,cI as _t,bZ as St,bk as Ct,b5 as Pt,y as Bt,bJ as Mt,bA as de,bB as ce,ab as me,dp as ue,w as pe,au as be,dg as ge,ds as he}from"./main-dcb9570d.js";import{ar as Ot,eD as fe,a1 as ve,aC as xe,dD as ye,an as we,ej as _e,e0 as ot,c as rt,a8 as st,a0 as jt,af as Nt,bO as kt,fu as Se,cn as Ce,aG as Pe,x as Me,ax as Ft,dC as Vt,c0 as lt,da as Oe,dp as Ne,ak as ke,fd as ze,cG as Re,f0 as Le,bY as Ie,aS as qe,b0 as Ae,aq as Ht,N as Ee,eF as Te,aR as Ue,c$ as De,cT as $e,fs as Be,ay as je,et as Fe}from"./chunk-bf63f42b.js";var Ve=new ne("MAT_BUTTON_CONFIG");function Gt(g){return g==null?void 0:re(g)}var Yt=(()=>{class g{_elementRef=A(ee);_ngZone=A(qt);_animationsDisabled=ve();_config=A(Ve,{optional:!0});_focusMonitor=A(xe);_cleanupClick;_renderer=A(oe);_rippleLoader=A(ye);_isAnchor;_isFab=!1;color;get disableRipple(){return this._disableRipple}set disableRipple(t){this._disableRipple=t,this._updateRippleDisabled()}_disableRipple=!1;get disabled(){return this._disabled}set disabled(t){this._disabled=t,this._updateRippleDisabled()}_disabled=!1;ariaDisabled;disabledInteractive;tabIndex;set _tabindex(t){this.tabIndex=t}showProgress=Q(!1,{transform:tt});constructor(){A(we).load(_e);let t=this._elementRef.nativeElement;this._isAnchor=t.tagName==="A",this.disabledInteractive=this._config?.disabledInteractive??!1,this.color=this._config?.color??null,this._rippleLoader?.configureRipple(t,{className:"mat-mdc-button-ripple"})}ngAfterViewInit(){this._focusMonitor.monitor(this._elementRef,!0),this._isAnchor&&this._setupAsAnchor()}ngOnDestroy(){this._cleanupClick?.(),this._focusMonitor.stopMonitoring(this._elementRef),this._rippleLoader?.destroyRipple(this._elementRef.nativeElement)}focus(t="program",e){t?this._focusMonitor.focusVia(this._elementRef.nativeElement,t,e):this._elementRef.nativeElement.focus(e)}_getAriaDisabled(){return this.ariaDisabled!=null?this.ariaDisabled:this._isAnchor?this.disabled||null:this.disabled&&this.disabledInteractive?!0:null}_getDisabledAttribute(){return this.disabledInteractive||!this.disabled?null:!0}_updateRippleDisabled(){this._rippleLoader?.setDisabled(this._elementRef.nativeElement,this.disableRipple||this.disabled)}_getTabIndex(){return this._isAnchor?this.disabled&&!this.disabledInteractive?-1:this.tabIndex:this.tabIndex}_setupAsAnchor(){this._cleanupClick=this._ngZone.runOutsideAngular(()=>this._renderer.listen(this._elementRef.nativeElement,"click",t=>{this.disabled&&(t.preventDefault(),t.stopImmediatePropagation())}))}static \u0275fac=function(t){return new(t||g)};static \u0275dir=ie({type:g,hostAttrs:[1,"mat-mdc-button-base"],hostVars:15,hostBindings:function(t,e){t&2&&(E("disabled",e._getDisabledAttribute())("aria-disabled",e._getAriaDisabled())("tabindex",e._getTabIndex()),ae(e.color?"mat-"+e.color:""),T("mat-mdc-button-progress-indicator-shown",e.showProgress())("mat-mdc-button-disabled",e.disabled)("mat-mdc-button-disabled-interactive",e.disabledInteractive)("mat-unthemed",!e.color)("_mat-animation-noopable",e._animationsDisabled))},inputs:{color:"color",disableRipple:[2,"disableRipple","disableRipple",tt],disabled:[2,"disabled","disabled",tt],ariaDisabled:[2,"aria-disabled","ariaDisabled",tt],disabledInteractive:[2,"disabledInteractive","disabledInteractive",tt],tabIndex:[2,"tabIndex","tabIndex",Gt],_tabindex:[2,"tabindex","_tabindex",Gt],showProgress:[1,"showProgress"]}})}return g})(),He=(()=>{class g extends Yt{constructor(){super(),this._rippleLoader.configureRipple(this._elementRef.nativeElement,{centered:!0})}static \u0275fac=function(t){return new(t||g)};static \u0275cmp=(function(){let t=["*",[["","progressIndicator",""]]],e=["*","[progressIndicator]"];function l(m,y){m&1&&(bt(0,"div",1),J(1,1),gt())}return V({type:g,selectors:[["button","mat-icon-button",""],["a","mat-icon-button",""],["button","matIconButton",""],["a","matIconButton",""]],hostAttrs:[1,"mdc-icon-button","mat-mdc-icon-button"],exportAs:["matButton","matAnchor"],features:[Lt],ngContentSelectors:e,decls:5,vars:1,consts:[[1,"mat-mdc-button-persistent-ripple","mdc-icon-button__ripple"],[1,"mat-mdc-button-progress-indicator-container"],[1,"mat-focus-indicator"],[1,"mat-mdc-button-touch-target"]],template:function(m,y){m&1&&(It(t),it(0,"span",0),J(1),_(2,l,2,0,"div",1),it(3,"span",2)(4,"span",3)),m&2&&(n(2),S(y.showProgress()?2:-1))},styles:[`.mat-mdc-icon-button {
  -webkit-user-select: none;
  user-select: none;
  display: inline-block;
  position: relative;
  box-sizing: border-box;
  border: none;
  outline: none;
  background-color: transparent;
  fill: currentColor;
  text-decoration: none;
  cursor: pointer;
  z-index: 0;
  overflow: visible;
  border-radius: var(--%NS%mat-icon-button-container-shape, var(--%NS%mat-sys-corner-full, 50%));
  flex-shrink: 0;
  text-align: center;
  width: var(--%NS%mat-icon-button-state-layer-size, 40px);
  height: var(--%NS%mat-icon-button-state-layer-size, 40px);
  padding: calc(calc(var(--%NS%mat-icon-button-state-layer-size, 40px) - var(--%NS%mat-icon-button-icon-size, 24px)) / 2);
  font-size: var(--%NS%mat-icon-button-icon-size, 24px);
  color: var(--%NS%mat-icon-button-icon-color, var(--%NS%mat-sys-on-surface-variant));
  -webkit-tap-highlight-color: transparent;
}
.mat-mdc-icon-button .mat-mdc-button-ripple,
.mat-mdc-icon-button .mat-mdc-button-persistent-ripple,
.mat-mdc-icon-button .mat-mdc-button-persistent-ripple::before {
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  position: absolute;
  pointer-events: none;
  border-radius: inherit;
}
.mat-mdc-icon-button .mat-mdc-button-ripple {
  overflow: hidden;
}
.mat-mdc-icon-button .mat-mdc-button-persistent-ripple::before {
  content: "";
  opacity: 0;
}
.mat-mdc-icon-button .mdc-button__label,
.mat-mdc-icon-button .mat-icon {
  z-index: 1;
  position: relative;
}
.mat-mdc-icon-button .mat-focus-indicator {
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  position: absolute;
  border-radius: inherit;
}
.mat-mdc-icon-button:focus-visible > .mat-focus-indicator::before {
  content: "";
  border-radius: inherit;
}
.mat-mdc-icon-button .mat-ripple-element {
  background-color: var(--%NS%mat-icon-button-ripple-color, color-mix(in srgb, var(--%NS%mat-sys-on-surface-variant) calc(var(--%NS%mat-sys-pressed-state-layer-opacity) * 100%), transparent));
}
.mat-mdc-icon-button .mat-mdc-button-persistent-ripple::before {
  background-color: var(--%NS%mat-icon-button-state-layer-color, var(--%NS%mat-sys-on-surface-variant));
}
.mat-mdc-icon-button.mat-mdc-button-disabled .mat-mdc-button-persistent-ripple::before {
  background-color: var(--%NS%mat-icon-button-disabled-state-layer-color, var(--%NS%mat-sys-on-surface-variant));
}
.mat-mdc-icon-button:hover > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-icon-button-hover-state-layer-opacity, var(--%NS%mat-sys-hover-state-layer-opacity));
}
.mat-mdc-icon-button.cdk-program-focused > .mat-mdc-button-persistent-ripple::before, .mat-mdc-icon-button.cdk-keyboard-focused > .mat-mdc-button-persistent-ripple::before, .mat-mdc-icon-button.mat-mdc-button-disabled-interactive:focus > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-icon-button-focus-state-layer-opacity, var(--%NS%mat-sys-focus-state-layer-opacity));
}
.mat-mdc-icon-button:active > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-icon-button-pressed-state-layer-opacity, var(--%NS%mat-sys-pressed-state-layer-opacity));
}
.mat-mdc-icon-button .mat-mdc-button-touch-target {
  position: absolute;
  top: 50%;
  height: var(--%NS%mat-icon-button-touch-target-size, 48px);
  display: var(--%NS%mat-icon-button-touch-target-display, block);
  left: 50%;
  width: var(--%NS%mat-icon-button-touch-target-size, 48px);
  transform: translate(-50%, -50%);
}
.mat-mdc-icon-button._mat-animation-noopable {
  transition: none !important;
  animation: none !important;
}
.mat-mdc-icon-button[disabled], .mat-mdc-icon-button.mat-mdc-button-disabled {
  cursor: default;
  pointer-events: none;
  color: var(--%NS%mat-icon-button-disabled-icon-color, color-mix(in srgb, var(--%NS%mat-sys-on-surface) 38%, transparent));
}
.mat-mdc-icon-button.mat-mdc-button-disabled-interactive {
  pointer-events: auto;
}
.mat-mdc-icon-button img,
.mat-mdc-icon-button svg {
  width: var(--%NS%mat-icon-button-icon-size, 24px);
  height: var(--%NS%mat-icon-button-icon-size, 24px);
  vertical-align: baseline;
}
.mat-mdc-icon-button .mat-mdc-button-progress-indicator-container .mdc-circular-progress__determinate-circle-graphic {
  width: inherit;
  height: inherit;
}
.mat-mdc-icon-button .mat-mdc-button-progress-indicator-container .mdc-circular-progress__indeterminate-circle-graphic {
  height: 100%;
}
.mat-mdc-icon-button .mat-mdc-button-persistent-ripple {
  border-radius: var(--%NS%mat-icon-button-container-shape, var(--%NS%mat-sys-corner-full, 50%));
}
.mat-mdc-icon-button[hidden] {
  display: none;
}
.mat-mdc-icon-button.mat-unthemed:not(.mdc-ripple-upgraded):focus::before, .mat-mdc-icon-button.mat-primary:not(.mdc-ripple-upgraded):focus::before, .mat-mdc-icon-button.mat-accent:not(.mdc-ripple-upgraded):focus::before, .mat-mdc-icon-button.mat-warn:not(.mdc-ripple-upgraded):focus::before {
  background: transparent;
  opacity: 1;
}

.mat-mdc-button-progress-indicator-container {
  position: absolute;
  inset-inline-start: 0;
  inset-block-start: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
}

.mat-mdc-button-progress-indicator-shown mat-icon {
  visibility: hidden;
}
`,`@media (forced-colors: active) {
  .mat-mdc-button:not(.mdc-button--outlined),
  .mat-mdc-unelevated-button:not(.mdc-button--outlined),
  .mat-mdc-raised-button:not(.mdc-button--outlined),
  .mat-mdc-outlined-button:not(.mdc-button--outlined),
  .mat-mdc-button-base.mat-tonal-button,
  .mat-mdc-icon-button.mat-mdc-icon-button,
  .mat-mdc-outlined-button .mdc-button__ripple {
    outline: solid 1px;
  }
}
`],encapsulation:2})})()}return g})(),Wt=new Map([["text",["mat-mdc-button"]],["filled",["mdc-button--unelevated","mat-mdc-unelevated-button"]],["elevated",["mdc-button--raised","mat-mdc-raised-button"]],["outlined",["mdc-button--outlined","mat-mdc-outlined-button"]],["tonal",["mat-tonal-button"]]]),Zt=(()=>{class g extends Yt{get appearance(){return this._appearance}set appearance(t){this.setAppearance(t||this._config?.defaultAppearance||"text")}_appearance=null;constructor(){super();let t=Ge(this._elementRef.nativeElement);t&&this.setAppearance(t)}setAppearance(t){if(t===this._appearance)return;let e=this._elementRef.nativeElement.classList,l=this._appearance?Wt.get(this._appearance):null,m=Wt.get(t);l&&e.remove(...l),e.add(...m),this._appearance=t}static \u0275fac=function(t){return new(t||g)};static \u0275cmp=(function(){let t=[[["",8,"material-icons",3,"iconPositionEnd",""],["mat-icon",3,"iconPositionEnd",""],["","matButtonIcon","",3,"iconPositionEnd",""],["",8,"material-symbols-outlined",3,"iconPositionEnd",""],["",8,"material-symbols-rounded",3,"iconPositionEnd",""],["",8,"material-symbols-sharp",3,"iconPositionEnd",""]],"*",[["","iconPositionEnd","",8,"material-icons"],["mat-icon","iconPositionEnd",""],["","matButtonIcon","","iconPositionEnd",""],["","iconPositionEnd","",8,"material-symbols-outlined"],["","iconPositionEnd","",8,"material-symbols-rounded"],["","iconPositionEnd","",8,"material-symbols-sharp"]],[["","progressIndicator",""]]],e=[".material-icons:not([iconPositionEnd]), mat-icon:not([iconPositionEnd]), [matButtonIcon]:not([iconPositionEnd]), .material-symbols-outlined:not([iconPositionEnd]), .material-symbols-rounded:not([iconPositionEnd]), .material-symbols-sharp:not([iconPositionEnd])","*",".material-icons[iconPositionEnd], mat-icon[iconPositionEnd], [matButtonIcon][iconPositionEnd], .material-symbols-outlined[iconPositionEnd], .material-symbols-rounded[iconPositionEnd], .material-symbols-sharp[iconPositionEnd]","[progressIndicator]"];function l(m,y){m&1&&(bt(0,"div",2),J(1,3),gt())}return V({type:g,selectors:[["button","matButton",""],["a","matButton",""],["button","mat-button",""],["button","mat-raised-button",""],["button","mat-flat-button",""],["button","mat-stroked-button",""],["a","mat-button",""],["a","mat-raised-button",""],["a","mat-flat-button",""],["a","mat-stroked-button",""]],hostAttrs:[1,"mdc-button"],inputs:{appearance:[0,"matButton","appearance"]},exportAs:["matButton","matAnchor"],features:[Lt],ngContentSelectors:e,decls:8,vars:5,consts:[[1,"mat-mdc-button-persistent-ripple"],[1,"mdc-button__label"],[1,"mat-mdc-button-progress-indicator-container"],[1,"mat-focus-indicator"],[1,"mat-mdc-button-touch-target"]],template:function(m,y){m&1&&(It(t),it(0,"span",0),J(1),bt(2,"span",1),J(3,1),gt(),J(4,2),_(5,l,2,0,"div",2),it(6,"span",3)(7,"span",4)),m&2&&(T("mdc-button__ripple",!y._isFab)("mdc-fab__ripple",y._isFab),n(5),S(y.showProgress()?5:-1))},styles:[`.mat-mdc-button-base {
  text-decoration: none;
}
.mat-mdc-button-base .mat-icon {
  min-height: fit-content;
  flex-shrink: 0;
}
@media (hover: none) {
  .mat-mdc-button-base:hover > span.mat-mdc-button-persistent-ripple::before {
    opacity: 0;
  }
}

.mdc-button {
  -webkit-user-select: none;
  user-select: none;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  min-width: 64px;
  border: none;
  outline: none;
  line-height: inherit;
  -webkit-appearance: none;
  overflow: visible;
  vertical-align: middle;
  background: transparent;
  padding: 0 8px;
}
.mdc-button::-moz-focus-inner {
  padding: 0;
  border: 0;
}
.mdc-button:active {
  outline: none;
}
.mdc-button:hover {
  cursor: pointer;
}
.mdc-button:disabled {
  cursor: default;
  pointer-events: none;
}
.mdc-button[hidden] {
  display: none;
}
.mdc-button .mdc-button__label {
  position: relative;
}

.mat-mdc-button {
  padding: 0 var(--%NS%mat-button-text-horizontal-padding, 12px);
  height: var(--%NS%mat-button-text-container-height, 40px);
  font-family: var(--%NS%mat-button-text-label-text-font, var(--%NS%mat-sys-label-large-font));
  font-size: var(--%NS%mat-button-text-label-text-size, var(--%NS%mat-sys-label-large-size));
  letter-spacing: var(--%NS%mat-button-text-label-text-tracking, var(--%NS%mat-sys-label-large-tracking));
  text-transform: var(--%NS%mat-button-text-label-text-transform);
  font-weight: var(--%NS%mat-button-text-label-text-weight, var(--%NS%mat-sys-label-large-weight));
}
.mat-mdc-button, .mat-mdc-button .mdc-button__ripple {
  border-radius: var(--%NS%mat-button-text-container-shape, var(--%NS%mat-sys-corner-full));
}
.mat-mdc-button:not(:disabled) {
  color: var(--%NS%mat-button-text-label-text-color, var(--%NS%mat-sys-primary));
}
.mat-mdc-button[disabled], .mat-mdc-button.mat-mdc-button-disabled {
  cursor: default;
  pointer-events: none;
  color: var(--%NS%mat-button-text-disabled-label-text-color, color-mix(in srgb, var(--%NS%mat-sys-on-surface) 38%, transparent));
}
.mat-mdc-button.mat-mdc-button-disabled-interactive {
  pointer-events: auto;
}
.mat-mdc-button:has(.material-icons, .material-symbols-outlined, .material-symbols-rounded,
.material-symbols-sharp, mat-icon, [matButtonIcon]) {
  padding: 0 var(--%NS%mat-button-text-with-icon-horizontal-padding, 16px);
}
.mat-mdc-button > .mat-icon {
  margin-right: var(--%NS%mat-button-text-icon-spacing, 8px);
  margin-left: var(--%NS%mat-button-text-icon-offset, -4px);
}
[dir=rtl] .mat-mdc-button > .mat-icon {
  margin-right: var(--%NS%mat-button-text-icon-offset, -4px);
  margin-left: var(--%NS%mat-button-text-icon-spacing, 8px);
}
.mat-mdc-button .mdc-button__label + .mat-icon {
  margin-right: var(--%NS%mat-button-text-icon-offset, -4px);
  margin-left: var(--%NS%mat-button-text-icon-spacing, 8px);
}
[dir=rtl] .mat-mdc-button .mdc-button__label + .mat-icon {
  margin-right: var(--%NS%mat-button-text-icon-spacing, 8px);
  margin-left: var(--%NS%mat-button-text-icon-offset, -4px);
}
.mat-mdc-button .mat-ripple-element {
  background-color: var(--%NS%mat-button-text-ripple-color, color-mix(in srgb, var(--%NS%mat-sys-primary) calc(var(--%NS%mat-sys-pressed-state-layer-opacity) * 100%), transparent));
}
.mat-mdc-button .mat-mdc-button-persistent-ripple::before {
  background-color: var(--%NS%mat-button-text-state-layer-color, var(--%NS%mat-sys-primary));
}
.mat-mdc-button.mat-mdc-button-disabled .mat-mdc-button-persistent-ripple::before {
  background-color: var(--%NS%mat-button-text-disabled-state-layer-color, var(--%NS%mat-sys-on-surface-variant));
}
.mat-mdc-button:hover > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-text-hover-state-layer-opacity, var(--%NS%mat-sys-hover-state-layer-opacity));
}
.mat-mdc-button.cdk-program-focused > .mat-mdc-button-persistent-ripple::before, .mat-mdc-button.cdk-keyboard-focused > .mat-mdc-button-persistent-ripple::before, .mat-mdc-button.mat-mdc-button-disabled-interactive:focus > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-text-focus-state-layer-opacity, var(--%NS%mat-sys-focus-state-layer-opacity));
}
.mat-mdc-button:active > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-text-pressed-state-layer-opacity, var(--%NS%mat-sys-pressed-state-layer-opacity));
}
.mat-mdc-button .mat-mdc-button-touch-target {
  position: absolute;
  top: 50%;
  height: var(--%NS%mat-button-text-touch-target-size, 48px);
  display: var(--%NS%mat-button-text-touch-target-display, block);
  left: 0;
  right: 0;
  transform: translateY(-50%);
}

.mat-mdc-unelevated-button {
  transition: box-shadow 280ms cubic-bezier(0.4, 0, 0.2, 1);
  height: var(--%NS%mat-button-filled-container-height, 40px);
  font-family: var(--%NS%mat-button-filled-label-text-font, var(--%NS%mat-sys-label-large-font));
  font-size: var(--%NS%mat-button-filled-label-text-size, var(--%NS%mat-sys-label-large-size));
  letter-spacing: var(--%NS%mat-button-filled-label-text-tracking, var(--%NS%mat-sys-label-large-tracking));
  text-transform: var(--%NS%mat-button-filled-label-text-transform);
  font-weight: var(--%NS%mat-button-filled-label-text-weight, var(--%NS%mat-sys-label-large-weight));
  padding: 0 var(--%NS%mat-button-filled-horizontal-padding, 24px);
}
.mat-mdc-unelevated-button > .mat-icon {
  margin-right: var(--%NS%mat-button-filled-icon-spacing, 8px);
  margin-left: var(--%NS%mat-button-filled-icon-offset, -8px);
}
[dir=rtl] .mat-mdc-unelevated-button > .mat-icon {
  margin-right: var(--%NS%mat-button-filled-icon-offset, -8px);
  margin-left: var(--%NS%mat-button-filled-icon-spacing, 8px);
}
.mat-mdc-unelevated-button .mdc-button__label + .mat-icon {
  margin-right: var(--%NS%mat-button-filled-icon-offset, -8px);
  margin-left: var(--%NS%mat-button-filled-icon-spacing, 8px);
}
[dir=rtl] .mat-mdc-unelevated-button .mdc-button__label + .mat-icon {
  margin-right: var(--%NS%mat-button-filled-icon-spacing, 8px);
  margin-left: var(--%NS%mat-button-filled-icon-offset, -8px);
}
.mat-mdc-unelevated-button .mat-ripple-element {
  background-color: var(--%NS%mat-button-filled-ripple-color, color-mix(in srgb, var(--%NS%mat-sys-on-primary) calc(var(--%NS%mat-sys-pressed-state-layer-opacity) * 100%), transparent));
}
.mat-mdc-unelevated-button .mat-mdc-button-persistent-ripple::before {
  background-color: var(--%NS%mat-button-filled-state-layer-color, var(--%NS%mat-sys-on-primary));
}
.mat-mdc-unelevated-button.mat-mdc-button-disabled .mat-mdc-button-persistent-ripple::before {
  background-color: var(--%NS%mat-button-filled-disabled-state-layer-color, var(--%NS%mat-sys-on-surface-variant));
}
.mat-mdc-unelevated-button:hover > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-filled-hover-state-layer-opacity, var(--%NS%mat-sys-hover-state-layer-opacity));
}
.mat-mdc-unelevated-button.cdk-program-focused > .mat-mdc-button-persistent-ripple::before, .mat-mdc-unelevated-button.cdk-keyboard-focused > .mat-mdc-button-persistent-ripple::before, .mat-mdc-unelevated-button.mat-mdc-button-disabled-interactive:focus > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-filled-focus-state-layer-opacity, var(--%NS%mat-sys-focus-state-layer-opacity));
}
.mat-mdc-unelevated-button:active > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-filled-pressed-state-layer-opacity, var(--%NS%mat-sys-pressed-state-layer-opacity));
}
.mat-mdc-unelevated-button .mat-mdc-button-touch-target {
  position: absolute;
  top: 50%;
  height: var(--%NS%mat-button-filled-touch-target-size, 48px);
  display: var(--%NS%mat-button-filled-touch-target-display, block);
  left: 0;
  right: 0;
  transform: translateY(-50%);
}
.mat-mdc-unelevated-button:not(:disabled) {
  color: var(--%NS%mat-button-filled-label-text-color, var(--%NS%mat-sys-on-primary));
  background-color: var(--%NS%mat-button-filled-container-color, var(--%NS%mat-sys-primary));
}
.mat-mdc-unelevated-button, .mat-mdc-unelevated-button .mdc-button__ripple {
  border-radius: var(--%NS%mat-button-filled-container-shape, var(--%NS%mat-sys-corner-full));
}
.mat-mdc-unelevated-button .mat-mdc-button-progress-indicator-container {
  --%NS%mat-progress-spinner-active-indicator-color: var(--%NS%mat-button-filled-progress-active-indicator-color, var(--%NS%mat-sys-on-primary));
}
.mat-mdc-unelevated-button[disabled], .mat-mdc-unelevated-button.mat-mdc-button-disabled {
  cursor: default;
  pointer-events: none;
  color: var(--%NS%mat-button-filled-disabled-label-text-color, color-mix(in srgb, var(--%NS%mat-sys-on-surface) 38%, transparent));
  background-color: var(--%NS%mat-button-filled-disabled-container-color, color-mix(in srgb, var(--%NS%mat-sys-on-surface) 12%, transparent));
}
.mat-mdc-unelevated-button.mat-mdc-button-disabled-interactive {
  pointer-events: auto;
}

.mat-mdc-raised-button {
  transition: box-shadow 280ms cubic-bezier(0.4, 0, 0.2, 1);
  box-shadow: var(--%NS%mat-button-protected-container-elevation-shadow, var(--%NS%mat-sys-level1));
  height: var(--%NS%mat-button-protected-container-height, 40px);
  font-family: var(--%NS%mat-button-protected-label-text-font, var(--%NS%mat-sys-label-large-font));
  font-size: var(--%NS%mat-button-protected-label-text-size, var(--%NS%mat-sys-label-large-size));
  letter-spacing: var(--%NS%mat-button-protected-label-text-tracking, var(--%NS%mat-sys-label-large-tracking));
  text-transform: var(--%NS%mat-button-protected-label-text-transform);
  font-weight: var(--%NS%mat-button-protected-label-text-weight, var(--%NS%mat-sys-label-large-weight));
  padding: 0 var(--%NS%mat-button-protected-horizontal-padding, 24px);
}
.mat-mdc-raised-button > .mat-icon {
  margin-right: var(--%NS%mat-button-protected-icon-spacing, 8px);
  margin-left: var(--%NS%mat-button-protected-icon-offset, -8px);
}
[dir=rtl] .mat-mdc-raised-button > .mat-icon {
  margin-right: var(--%NS%mat-button-protected-icon-offset, -8px);
  margin-left: var(--%NS%mat-button-protected-icon-spacing, 8px);
}
.mat-mdc-raised-button .mdc-button__label + .mat-icon {
  margin-right: var(--%NS%mat-button-protected-icon-offset, -8px);
  margin-left: var(--%NS%mat-button-protected-icon-spacing, 8px);
}
[dir=rtl] .mat-mdc-raised-button .mdc-button__label + .mat-icon {
  margin-right: var(--%NS%mat-button-protected-icon-spacing, 8px);
  margin-left: var(--%NS%mat-button-protected-icon-offset, -8px);
}
.mat-mdc-raised-button .mat-ripple-element {
  background-color: var(--%NS%mat-button-protected-ripple-color, color-mix(in srgb, var(--%NS%mat-sys-primary) calc(var(--%NS%mat-sys-pressed-state-layer-opacity) * 100%), transparent));
}
.mat-mdc-raised-button .mat-mdc-button-persistent-ripple::before {
  background-color: var(--%NS%mat-button-protected-state-layer-color, var(--%NS%mat-sys-primary));
}
.mat-mdc-raised-button.mat-mdc-button-disabled .mat-mdc-button-persistent-ripple::before {
  background-color: var(--%NS%mat-button-protected-disabled-state-layer-color, var(--%NS%mat-sys-on-surface-variant));
}
.mat-mdc-raised-button:hover > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-protected-hover-state-layer-opacity, var(--%NS%mat-sys-hover-state-layer-opacity));
}
.mat-mdc-raised-button.cdk-program-focused > .mat-mdc-button-persistent-ripple::before, .mat-mdc-raised-button.cdk-keyboard-focused > .mat-mdc-button-persistent-ripple::before, .mat-mdc-raised-button.mat-mdc-button-disabled-interactive:focus > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-protected-focus-state-layer-opacity, var(--%NS%mat-sys-focus-state-layer-opacity));
}
.mat-mdc-raised-button:active > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-protected-pressed-state-layer-opacity, var(--%NS%mat-sys-pressed-state-layer-opacity));
}
.mat-mdc-raised-button .mat-mdc-button-touch-target {
  position: absolute;
  top: 50%;
  height: var(--%NS%mat-button-protected-touch-target-size, 48px);
  display: var(--%NS%mat-button-protected-touch-target-display, block);
  left: 0;
  right: 0;
  transform: translateY(-50%);
}
.mat-mdc-raised-button:not(:disabled) {
  color: var(--%NS%mat-button-protected-label-text-color, var(--%NS%mat-sys-primary));
  background-color: var(--%NS%mat-button-protected-container-color, var(--%NS%mat-sys-surface));
}
.mat-mdc-raised-button, .mat-mdc-raised-button .mdc-button__ripple {
  border-radius: var(--%NS%mat-button-protected-container-shape, var(--%NS%mat-sys-corner-full));
}
@media (hover: hover) {
  .mat-mdc-raised-button:hover {
    box-shadow: var(--%NS%mat-button-protected-hover-container-elevation-shadow, var(--%NS%mat-sys-level2));
  }
}
.mat-mdc-raised-button:focus {
  box-shadow: var(--%NS%mat-button-protected-focus-container-elevation-shadow, var(--%NS%mat-sys-level1));
}
.mat-mdc-raised-button:active, .mat-mdc-raised-button:focus:active {
  box-shadow: var(--%NS%mat-button-protected-pressed-container-elevation-shadow, var(--%NS%mat-sys-level1));
}
.mat-mdc-raised-button[disabled], .mat-mdc-raised-button.mat-mdc-button-disabled {
  cursor: default;
  pointer-events: none;
  color: var(--%NS%mat-button-protected-disabled-label-text-color, color-mix(in srgb, var(--%NS%mat-sys-on-surface) 38%, transparent));
  background-color: var(--%NS%mat-button-protected-disabled-container-color, color-mix(in srgb, var(--%NS%mat-sys-on-surface) 12%, transparent));
}
.mat-mdc-raised-button[disabled].mat-mdc-button-disabled, .mat-mdc-raised-button.mat-mdc-button-disabled.mat-mdc-button-disabled {
  box-shadow: var(--%NS%mat-button-protected-disabled-container-elevation-shadow, var(--%NS%mat-sys-level0));
}
.mat-mdc-raised-button.mat-mdc-button-disabled-interactive {
  pointer-events: auto;
}

.mat-mdc-outlined-button {
  border-style: solid;
  transition: border 280ms cubic-bezier(0.4, 0, 0.2, 1);
  height: var(--%NS%mat-button-outlined-container-height, 40px);
  font-family: var(--%NS%mat-button-outlined-label-text-font, var(--%NS%mat-sys-label-large-font));
  font-size: var(--%NS%mat-button-outlined-label-text-size, var(--%NS%mat-sys-label-large-size));
  letter-spacing: var(--%NS%mat-button-outlined-label-text-tracking, var(--%NS%mat-sys-label-large-tracking));
  text-transform: var(--%NS%mat-button-outlined-label-text-transform);
  font-weight: var(--%NS%mat-button-outlined-label-text-weight, var(--%NS%mat-sys-label-large-weight));
  border-radius: var(--%NS%mat-button-outlined-container-shape, var(--%NS%mat-sys-corner-full));
  border-width: var(--%NS%mat-button-outlined-outline-width, 1px);
  padding: 0 var(--%NS%mat-button-outlined-horizontal-padding, 24px);
}
.mat-mdc-outlined-button > .mat-icon {
  margin-right: var(--%NS%mat-button-outlined-icon-spacing, 8px);
  margin-left: var(--%NS%mat-button-outlined-icon-offset, -8px);
}
[dir=rtl] .mat-mdc-outlined-button > .mat-icon {
  margin-right: var(--%NS%mat-button-outlined-icon-offset, -8px);
  margin-left: var(--%NS%mat-button-outlined-icon-spacing, 8px);
}
.mat-mdc-outlined-button .mdc-button__label + .mat-icon {
  margin-right: var(--%NS%mat-button-outlined-icon-offset, -8px);
  margin-left: var(--%NS%mat-button-outlined-icon-spacing, 8px);
}
[dir=rtl] .mat-mdc-outlined-button .mdc-button__label + .mat-icon {
  margin-right: var(--%NS%mat-button-outlined-icon-spacing, 8px);
  margin-left: var(--%NS%mat-button-outlined-icon-offset, -8px);
}
.mat-mdc-outlined-button .mat-ripple-element {
  background-color: var(--%NS%mat-button-outlined-ripple-color, color-mix(in srgb, var(--%NS%mat-sys-primary) calc(var(--%NS%mat-sys-pressed-state-layer-opacity) * 100%), transparent));
}
.mat-mdc-outlined-button .mat-mdc-button-persistent-ripple::before {
  background-color: var(--%NS%mat-button-outlined-state-layer-color, var(--%NS%mat-sys-primary));
}
.mat-mdc-outlined-button.mat-mdc-button-disabled .mat-mdc-button-persistent-ripple::before {
  background-color: var(--%NS%mat-button-outlined-disabled-state-layer-color, var(--%NS%mat-sys-on-surface-variant));
}
.mat-mdc-outlined-button:hover > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-outlined-hover-state-layer-opacity, var(--%NS%mat-sys-hover-state-layer-opacity));
}
.mat-mdc-outlined-button.cdk-program-focused > .mat-mdc-button-persistent-ripple::before, .mat-mdc-outlined-button.cdk-keyboard-focused > .mat-mdc-button-persistent-ripple::before, .mat-mdc-outlined-button.mat-mdc-button-disabled-interactive:focus > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-outlined-focus-state-layer-opacity, var(--%NS%mat-sys-focus-state-layer-opacity));
}
.mat-mdc-outlined-button:active > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-outlined-pressed-state-layer-opacity, var(--%NS%mat-sys-pressed-state-layer-opacity));
}
.mat-mdc-outlined-button .mat-mdc-button-touch-target {
  position: absolute;
  top: 50%;
  height: var(--%NS%mat-button-outlined-touch-target-size, 48px);
  display: var(--%NS%mat-button-outlined-touch-target-display, block);
  left: 0;
  right: 0;
  transform: translateY(-50%);
}
.mat-mdc-outlined-button:not(:disabled) {
  color: var(--%NS%mat-button-outlined-label-text-color, var(--%NS%mat-sys-primary));
  border-color: var(--%NS%mat-button-outlined-outline-color, var(--%NS%mat-sys-outline));
}
.mat-mdc-outlined-button[disabled], .mat-mdc-outlined-button.mat-mdc-button-disabled {
  cursor: default;
  pointer-events: none;
  color: var(--%NS%mat-button-outlined-disabled-label-text-color, color-mix(in srgb, var(--%NS%mat-sys-on-surface) 38%, transparent));
  border-color: var(--%NS%mat-button-outlined-disabled-outline-color, color-mix(in srgb, var(--%NS%mat-sys-on-surface) 12%, transparent));
}
.mat-mdc-outlined-button.mat-mdc-button-disabled-interactive {
  pointer-events: auto;
}

.mat-tonal-button {
  transition: box-shadow 280ms cubic-bezier(0.4, 0, 0.2, 1);
  height: var(--%NS%mat-button-tonal-container-height, 40px);
  font-family: var(--%NS%mat-button-tonal-label-text-font, var(--%NS%mat-sys-label-large-font));
  font-size: var(--%NS%mat-button-tonal-label-text-size, var(--%NS%mat-sys-label-large-size));
  letter-spacing: var(--%NS%mat-button-tonal-label-text-tracking, var(--%NS%mat-sys-label-large-tracking));
  text-transform: var(--%NS%mat-button-tonal-label-text-transform);
  font-weight: var(--%NS%mat-button-tonal-label-text-weight, var(--%NS%mat-sys-label-large-weight));
  padding: 0 var(--%NS%mat-button-tonal-horizontal-padding, 24px);
}
.mat-tonal-button:not(:disabled) {
  color: var(--%NS%mat-button-tonal-label-text-color, var(--%NS%mat-sys-on-secondary-container));
  background-color: var(--%NS%mat-button-tonal-container-color, var(--%NS%mat-sys-secondary-container));
}
.mat-tonal-button, .mat-tonal-button .mdc-button__ripple {
  border-radius: var(--%NS%mat-button-tonal-container-shape, var(--%NS%mat-sys-corner-full));
}
.mat-tonal-button[disabled], .mat-tonal-button.mat-mdc-button-disabled {
  cursor: default;
  pointer-events: none;
  color: var(--%NS%mat-button-tonal-disabled-label-text-color, color-mix(in srgb, var(--%NS%mat-sys-on-surface) 38%, transparent));
  background-color: var(--%NS%mat-button-tonal-disabled-container-color, color-mix(in srgb, var(--%NS%mat-sys-on-surface) 12%, transparent));
}
.mat-tonal-button.mat-mdc-button-disabled-interactive {
  pointer-events: auto;
}
.mat-tonal-button > .mat-icon {
  margin-right: var(--%NS%mat-button-tonal-icon-spacing, 8px);
  margin-left: var(--%NS%mat-button-tonal-icon-offset, -8px);
}
[dir=rtl] .mat-tonal-button > .mat-icon {
  margin-right: var(--%NS%mat-button-tonal-icon-offset, -8px);
  margin-left: var(--%NS%mat-button-tonal-icon-spacing, 8px);
}
.mat-tonal-button .mdc-button__label + .mat-icon {
  margin-right: var(--%NS%mat-button-tonal-icon-offset, -8px);
  margin-left: var(--%NS%mat-button-tonal-icon-spacing, 8px);
}
[dir=rtl] .mat-tonal-button .mdc-button__label + .mat-icon {
  margin-right: var(--%NS%mat-button-tonal-icon-spacing, 8px);
  margin-left: var(--%NS%mat-button-tonal-icon-offset, -8px);
}
.mat-tonal-button .mat-ripple-element {
  background-color: var(--%NS%mat-button-tonal-ripple-color, color-mix(in srgb, var(--%NS%mat-sys-on-secondary-container) calc(var(--%NS%mat-sys-pressed-state-layer-opacity) * 100%), transparent));
}
.mat-tonal-button .mat-mdc-button-persistent-ripple::before {
  background-color: var(--%NS%mat-button-tonal-state-layer-color, var(--%NS%mat-sys-on-secondary-container));
}
.mat-tonal-button.mat-mdc-button-disabled .mat-mdc-button-persistent-ripple::before {
  background-color: var(--%NS%mat-button-tonal-disabled-state-layer-color, var(--%NS%mat-sys-on-surface-variant));
}
.mat-tonal-button:hover > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-tonal-hover-state-layer-opacity, var(--%NS%mat-sys-hover-state-layer-opacity));
}
.mat-tonal-button.cdk-program-focused > .mat-mdc-button-persistent-ripple::before, .mat-tonal-button.cdk-keyboard-focused > .mat-mdc-button-persistent-ripple::before, .mat-tonal-button.mat-mdc-button-disabled-interactive:focus > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-tonal-focus-state-layer-opacity, var(--%NS%mat-sys-focus-state-layer-opacity));
}
.mat-tonal-button:active > .mat-mdc-button-persistent-ripple::before {
  opacity: var(--%NS%mat-button-tonal-pressed-state-layer-opacity, var(--%NS%mat-sys-pressed-state-layer-opacity));
}
.mat-tonal-button .mat-mdc-button-touch-target {
  position: absolute;
  top: 50%;
  height: var(--%NS%mat-button-tonal-touch-target-size, 48px);
  display: var(--%NS%mat-button-tonal-touch-target-display, block);
  left: 0;
  right: 0;
  transform: translateY(-50%);
}

.mat-mdc-button,
.mat-mdc-unelevated-button,
.mat-mdc-raised-button,
.mat-mdc-outlined-button,
.mat-tonal-button {
  -webkit-tap-highlight-color: transparent;
}
.mat-mdc-button .mat-mdc-button-ripple,
.mat-mdc-button .mat-mdc-button-persistent-ripple,
.mat-mdc-button .mat-mdc-button-persistent-ripple::before,
.mat-mdc-unelevated-button .mat-mdc-button-ripple,
.mat-mdc-unelevated-button .mat-mdc-button-persistent-ripple,
.mat-mdc-unelevated-button .mat-mdc-button-persistent-ripple::before,
.mat-mdc-raised-button .mat-mdc-button-ripple,
.mat-mdc-raised-button .mat-mdc-button-persistent-ripple,
.mat-mdc-raised-button .mat-mdc-button-persistent-ripple::before,
.mat-mdc-outlined-button .mat-mdc-button-ripple,
.mat-mdc-outlined-button .mat-mdc-button-persistent-ripple,
.mat-mdc-outlined-button .mat-mdc-button-persistent-ripple::before,
.mat-tonal-button .mat-mdc-button-ripple,
.mat-tonal-button .mat-mdc-button-persistent-ripple,
.mat-tonal-button .mat-mdc-button-persistent-ripple::before {
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  position: absolute;
  pointer-events: none;
  border-radius: inherit;
}
.mat-mdc-button .mat-mdc-button-ripple,
.mat-mdc-unelevated-button .mat-mdc-button-ripple,
.mat-mdc-raised-button .mat-mdc-button-ripple,
.mat-mdc-outlined-button .mat-mdc-button-ripple,
.mat-tonal-button .mat-mdc-button-ripple {
  overflow: hidden;
}
.mat-mdc-button .mat-mdc-button-persistent-ripple::before,
.mat-mdc-unelevated-button .mat-mdc-button-persistent-ripple::before,
.mat-mdc-raised-button .mat-mdc-button-persistent-ripple::before,
.mat-mdc-outlined-button .mat-mdc-button-persistent-ripple::before,
.mat-tonal-button .mat-mdc-button-persistent-ripple::before {
  content: "";
  opacity: 0;
}
.mat-mdc-button .mdc-button__label,
.mat-mdc-button .mat-icon,
.mat-mdc-unelevated-button .mdc-button__label,
.mat-mdc-unelevated-button .mat-icon,
.mat-mdc-raised-button .mdc-button__label,
.mat-mdc-raised-button .mat-icon,
.mat-mdc-outlined-button .mdc-button__label,
.mat-mdc-outlined-button .mat-icon,
.mat-tonal-button .mdc-button__label,
.mat-tonal-button .mat-icon {
  z-index: 1;
  position: relative;
}
.mat-mdc-button .mat-focus-indicator,
.mat-mdc-unelevated-button .mat-focus-indicator,
.mat-mdc-raised-button .mat-focus-indicator,
.mat-mdc-outlined-button .mat-focus-indicator,
.mat-tonal-button .mat-focus-indicator {
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  position: absolute;
  border-radius: inherit;
}
.mat-mdc-button:focus-visible > .mat-focus-indicator::before,
.mat-mdc-unelevated-button:focus-visible > .mat-focus-indicator::before,
.mat-mdc-raised-button:focus-visible > .mat-focus-indicator::before,
.mat-mdc-outlined-button:focus-visible > .mat-focus-indicator::before,
.mat-tonal-button:focus-visible > .mat-focus-indicator::before {
  content: "";
  border-radius: inherit;
}
.mat-mdc-button._mat-animation-noopable,
.mat-mdc-unelevated-button._mat-animation-noopable,
.mat-mdc-raised-button._mat-animation-noopable,
.mat-mdc-outlined-button._mat-animation-noopable,
.mat-tonal-button._mat-animation-noopable {
  transition: none !important;
  animation: none !important;
}
.mat-mdc-button > .mat-icon,
.mat-mdc-unelevated-button > .mat-icon,
.mat-mdc-raised-button > .mat-icon,
.mat-mdc-outlined-button > .mat-icon,
.mat-tonal-button > .mat-icon {
  display: inline-block;
  position: relative;
  vertical-align: top;
  font-size: 1.125rem;
  height: 1.125rem;
  width: 1.125rem;
}

.mat-mdc-outlined-button .mat-mdc-button-ripple,
.mat-mdc-outlined-button .mdc-button__ripple {
  top: -1px;
  left: -1px;
  bottom: -1px;
  right: -1px;
}

.mat-mdc-unelevated-button .mat-focus-indicator::before,
.mat-tonal-button .mat-focus-indicator::before,
.mat-mdc-raised-button .mat-focus-indicator::before {
  margin: calc(calc(var(--%NS%mat-focus-indicator-border-width, 3px) + 2px) * -1);
}

.mat-mdc-outlined-button .mat-focus-indicator::before {
  margin: calc(calc(var(--%NS%mat-focus-indicator-border-width, 3px) + 3px) * -1);
}

.mat-mdc-button-progress-indicator-container {
  position: absolute;
  inset-inline-start: 0;
  inset-block-start: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
}

.mat-mdc-button-progress-indicator-shown mat-icon,
.mat-mdc-button-progress-indicator-shown [matButtonIcon],
.mat-mdc-button-progress-indicator-shown .mdc-button__label {
  visibility: hidden;
}
`,`@media (forced-colors: active) {
  .mat-mdc-button:not(.mdc-button--outlined),
  .mat-mdc-unelevated-button:not(.mdc-button--outlined),
  .mat-mdc-raised-button:not(.mdc-button--outlined),
  .mat-mdc-outlined-button:not(.mdc-button--outlined),
  .mat-mdc-button-base.mat-tonal-button,
  .mat-mdc-icon-button.mat-mdc-icon-button,
  .mat-mdc-outlined-button .mdc-button__ripple {
    outline: solid 1px;
  }
}
`],encapsulation:2})})()}return g})();function Ge(g){return g.hasAttribute("mat-raised-button")?"elevated":g.hasAttribute("mat-stroked-button")?"outlined":g.hasAttribute("mat-flat-button")?"filled":g.hasAttribute("mat-button")?"text":null}var Kt=(()=>{class g{static \u0275fac=function(t){return new(t||g)};static \u0275mod=Xt({type:g});static \u0275inj=te({imports:[Ot,fe]})}return g})(),Ye=class zt{model=Q.required();actions=Q.required();popup=U(()=>Et(et({},this.model().popup),{onClose:M=>{M.stopPropagation(),this.actions().close()}}));static \u0275fac=function(M){return new(M||zt)};static \u0275cmp=(function(){let M=(C,k)=>k.id;function t(C,k){if(C&1&&(o(0,"div",1),B(1,"app-indicator",3),o(2,"span"),d(3),a()()),C&2){let h=c(2);n(3),b(h.model().loadingLabel)}}function e(C,k){if(C&1&&(o(0,"p",8),d(1),a()),C&2){let h=c().$implicit;n(),b(h.blurb)}}function l(C,k){if(C&1&&(o(0,"div",10)(1,"span",11)(2,"mat-icon"),d(3),a()()()),C&2){let h=c().$implicit;n(3),b(h.icon)}}function m(C,k){if(C&1&&(o(0,"section",6)(1,"div",7)(2,"h3",8),d(3),a(),_(4,e,2,1,"p",8),B(5,"div",9),_(6,l,4,1,"div",10),a()()),C&2){let h=k.$implicit;T("explanation-popup__item--span-1",h.layout==="span-1")("explanation-popup__item--span-2",h.layout==="span-2")("explanation-popup__item--span-3",h.layout==="span-3"),n(3),b(h.title),n(),S(h.blurb?4:-1),n(),P("appLazyHtmlImages",!0)("innerHTML",h.html,At),n(),S(h.showIcon?6:-1)}}function y(C,k){if(C&1&&(o(0,"div",2)(1,"div",4),Y(2,m,7,11,"section",5,M),a()()),C&2){let h=c(2);n(2),W(h.model().sections)}}function O(C,k){if(C&1&&(o(0,"app-popup",0),_(1,t,4,1,"div",1)(2,y,4,0,"div",2),a()),C&2){let h=c();P("model",h.popup())("zIndex",h.model().zIndex),n(),S(h.model().loading?1:2)}}return V({type:zt,selectors:[["app-explanation-dialog"]],inputs:{model:[1,"model"],actions:[1,"actions"]},decls:1,vars:1,consts:[[3,"model","zIndex"],[1,"explanation-popup__loading-body"],[1,"explanation-popup__body"],["kind","load-ring","state","loading"],[1,"explanation-popup__grid"],[1,"explanation-popup__item",3,"explanation-popup__item--span-1","explanation-popup__item--span-2","explanation-popup__item--span-3"],[1,"explanation-popup__item"],[1,"explanation-popup__item-copy"],["data-i18n-ignore",""],["appLazyBgImage","","data-i18n-ignore","",1,"explanation-popup__html",3,"appLazyHtmlImages","innerHTML"],["aria-hidden","true",1,"explanation-popup__item-visual"],[1,"explanation-popup__visual-generic"]],template:function(C,k){C&1&&_(0,O,3,3,"app-popup",0),C&2&&S(k.model().open?0:-1)},dependencies:[ot,rt,st,jt,Nt],styles:["[_nghost-%COMP%]{display:contents}.explanation-popup__item[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%], .explanation-popup__item[_ngcontent-%COMP%]   p[_ngcontent-%COMP%]{margin:0}.explanation-popup__body[_ngcontent-%COMP%]{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:.12rem}.explanation-popup__loading-body[_ngcontent-%COMP%]{flex:1 1 auto;min-height:0;display:grid;place-items:center;gap:.74rem;color:#2a3d58c7;font-size:.92rem;font-weight:850;text-align:center}.explanation-popup__grid[_ngcontent-%COMP%]{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:.58rem}.explanation-popup__item[_ngcontent-%COMP%]{min-width:0;border:1px solid rgba(33,61,96,.12);border-radius:12px;background:#fff;padding:.74rem;box-shadow:0 7px 18px #172a480f}.explanation-popup__item-copy[_ngcontent-%COMP%]{min-width:0}.explanation-popup__item-visual[_ngcontent-%COMP%]{min-height:42px;display:flex;align-items:center;flex-wrap:wrap;gap:.42rem;margin-top:.52rem}.explanation-popup__visual-generic[_ngcontent-%COMP%]{min-width:0;min-height:40px;border:1px solid rgba(40,80,128,.14);border-radius:12px;background:#f7fbff;color:#245c9c;display:inline-flex;align-items:center;justify-content:center;gap:.34rem;box-shadow:inset 0 1px #ffffffbd}.explanation-popup__item--span-1[_ngcontent-%COMP%]{grid-column:span 1}.explanation-popup__item--span-2[_ngcontent-%COMP%]{grid-column:span 2}.explanation-popup__item--span-3[_ngcontent-%COMP%]{grid-column:1/-1}.explanation-popup__visual-generic[_ngcontent-%COMP%]{flex:0 0 46px}.explanation-popup__item-visual[_ngcontent-%COMP%]   .mat-icon[_ngcontent-%COMP%]{width:19px;height:19px;font-size:19px;line-height:19px}.explanation-popup__item[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{color:#1f3658;font-size:.9rem;font-weight:950;line-height:1.18}.explanation-popup__item[_ngcontent-%COMP%]   p[_ngcontent-%COMP%], .explanation-popup__html[_ngcontent-%COMP%]{color:#2d405cc2;font-size:.8rem;font-weight:700;line-height:1.34;overflow-wrap:anywhere}.explanation-popup__item[_ngcontent-%COMP%]   p[_ngcontent-%COMP%]{margin-top:.24rem}.explanation-popup__html[_ngcontent-%COMP%]{margin-top:.34rem}[_nghost-%COMP%]     .explanation-popup__html :where(p,ul,ol){margin:.3rem 0 0}[_nghost-%COMP%]     .explanation-popup__html :where(ul,ol){padding-left:1.1rem}[_nghost-%COMP%]     .explanation-popup__html :where(figure){margin:.58rem 0 0;display:flex;justify-content:center}[_nghost-%COMP%]     .explanation-popup__html :where(figure.explanation-seeded-visual,figure.lazy-image-frame-loading,figure.lazy-image-frame-loaded){position:relative;width:100%;min-height:176px;aspect-ratio:16/9;align-items:center;overflow:hidden;border:1px solid rgba(40,80,128,.14);border-radius:10px;background:linear-gradient(180deg,#f8fcffeb,#eff6ffeb);box-shadow:inset 0 1px #ffffffbd}[_nghost-%COMP%]     .explanation-popup__html :where(img){display:block;width:100%;height:auto;max-width:100%;max-height:280px;object-fit:contain;margin:.58rem auto 0;border:1px solid rgba(40,80,128,.14);border-radius:10px;background:#f5f8fc;box-shadow:inset 0 1px #ffffffbd}[_nghost-%COMP%]     .explanation-popup__html :where(figure.explanation-seeded-visual,figure.lazy-image-frame-loading,figure.lazy-image-frame-loaded)>img{position:absolute;inset:0;width:100%;height:100%;max-height:none;margin:0;border:0;border-radius:0;background:transparent;box-shadow:none;object-fit:contain;transition:opacity .12s ease-in}[_nghost-%COMP%]     .explanation-popup__html :where(figure.lazy-image-frame-loading)>img{opacity:0}[_nghost-%COMP%]     .explanation-popup__html :where(figure.lazy-image-frame-loaded)>img{opacity:1}[_nghost-%COMP%]     .explanation-popup__html :where(.lazy-image-frame-spinner){position:absolute;left:50%;top:50%;z-index:2;transform:translate(-50%,-50%)}[_nghost-%COMP%]     .explanation-popup__item--span-2 .explanation-popup__html :where(img), [_nghost-%COMP%]     .explanation-popup__item--span-3 .explanation-popup__html :where(img){width:100%}[_nghost-%COMP%]     .explanation-popup__item--span-2 .explanation-popup__html :where(img){max-height:300px}[_nghost-%COMP%]     .explanation-popup__item--span-3 .explanation-popup__html :where(img){max-height:340px}@media(max-width:760px){.explanation-popup__item--span-1[_ngcontent-%COMP%], .explanation-popup__item--span-2[_ngcontent-%COMP%], .explanation-popup__item--span-3[_ngcontent-%COMP%]{grid-column:auto}.explanation-popup__body[_ngcontent-%COMP%]{padding:0 .18rem .1rem}.explanation-popup__grid[_ngcontent-%COMP%]{grid-template-columns:1fr;gap:.48rem}.explanation-popup__item[_ngcontent-%COMP%]{padding:.62rem}.explanation-popup__item-visual[_ngcontent-%COMP%]{min-height:42px;gap:.34rem}.explanation-popup__visual-generic[_ngcontent-%COMP%]{min-height:36px;border-radius:10px}}"]})})()},We=Object.freeze({__proto__:null,ExplanationDialogComponent:Ye}),Ze=(()=>{class g{i18n=A(kt);demoBootstrapSelectorStore=A(Se);selector=A(Ce);usersService=this.selector.users;changeDetectorRef=A(se);ngZone=A(qt);contextRequest=null;contextRequestToken=0;contextControlled=!1;contextSelectorSeedReady=!1;selectedMode=H("member");open=!1;loadingState=H(!1);set loading(t){this.loadingState.set(t)}get loading(){return this.loadingState()}loadingPosition=0;progress=0;set loadingProgress(t){this.progress=t;let e=Number(t);this.loadingPosition=Number.isFinite(e)?Math.max(0,Math.min(1,e/100)):0}loadingLabel="demo.bootstrap.loading";loadingStage="selector";loadingUserList=!1;errorMessage="";submittingState=H(!1);set submitting(t){this.submittingState.set(t)}get submitting(){return this.submittingState()}rows=[];visibleUsers=[];selectedUser=null;selectedId="";set users(t){let e=this.contextRequest?.acceptsUser,l=this.selectedMode();this.visibleUsers=[],this.rows=t.map(m=>{let y=X.mediaImageVariantUrl(m.avatarUrl,"small"),O=m.initials?.trim()??"",C=this.selector.isNewProfile(m),k=(y||O)&&!C?{url:y,label:O,color:`user-color-${m.gender}`}:null,h=(m.status??"").trim().toUpperCase(),I=h==="B"?"blocked":h==="D"?"deleted":m.locationRequired?"location":"",r={user:m,avatar:k,id:m.id.trim(),name:m.name.trim(),city:m.city.trim(),genderLabel:m.gender==="woman"?"woman":"man",statusClass:I?`demo-user-item-${I}`:"",statusLabel:I?`demo.selector.status.${I}`:""};return!C&&(!e||e(m,l))&&this.visibleUsers.push(r),r}),this.refreshSelection()}title=Q("select.demo.user");subtitle=Q("demo.selector.subtitle");set selectedUserId(t){this.selectedId=t.trim(),this.refreshSelection()}refreshSelection(){this.selectedUser=this.selectedId?this.rows.find(t=>t.id===this.selectedId)??null:null}closeRequested=new Z;retryRequested=new Z;userSelected=new Z;newProfileRequested=new Z;constructor(){Tt(()=>{let t=this.demoBootstrapSelectorStore.demoBootstrapSelector();if(!t){this.resetContextState();return}le(()=>this.openContextRequest(t))})}onGlobalEscape(t){if(!this.open||!this.contextRequest)return;let e=t;e.defaultPrevented||(e.stopPropagation(),this.requestClose())}requestClose(){if(!this.submitting){if(this.contextRequest){this.contextRequest.onClose?.();return}this.closeRequested.emit()}}popupModel=U(()=>{this.i18n.revision();let t=this.demoBootstrapSelectorStore.demoBootstrapSelector(),e=[],l=this.newProfileMenuItems();l.length>0&&e.push({id:"new-profile",kind:"menu",menuKind:"inline",items:l});let m=this.selectorRoleMenuItems();return m.length>0&&e.push({id:"selector-role",kind:"menu",menuKind:"select",trigger:this.selectorRoleMenuTrigger(),items:m,panelAlign:"end"}),{title:t?t.title??"select.demo.user":this.title(),subtitle:t?t.subtitle??"demo.selector.subtitle":this.subtitle(),ariaLabel:"demo.selector.aria",closeAriaLabel:"demo.selector.close",size:"wide",height:"auto",headerLayout:"document",headerTone:"accent",headerPalette:"green",headerTitleTone:"neutral",bodyLayout:"flush",headerControls:e,onClose:()=>this.requestClose(),onMenuSelect:y=>this.onPopupMenuSelect(y)}});requestUserSelect(t){if(!(this.loading||this.submitting)){if(this.contextRequest){this.selectContextUser(t);return}this.userSelected.emit(t)}}requestRetry(){if(!(this.loading||this.submitting)){if(this.contextRequest){this.openContextRequest(this.contextRequest);return}this.retryRequested.emit()}}newProfileMenuItems(){return this.newProfileAvailable()?[{id:"new-profile",label:"new.demo.profile",icon:"person_add",kind:"action",layout:"action",compactOnMobile:!0,palette:"red",disabled:()=>this.loading||this.submitting,ariaLabel:"demo.profile.create.aria",context:{action:"new-profile"}}]:[]}selectorRoleMenuTrigger(){return{label:this.selectorRoleLabel(this.selectedMode()),icon:this.selectorRoleIcon(this.selectedMode()),trailingIcon:"expand_more",ariaLabel:"demo.selector.filter.aria",palette:this.selectorRolePalette(this.selectedMode()),layout:"pill",disabled:()=>this.submitting}}selectorRoleMenuItems(){let t=this.contextRequest?.selectableModes??[this.selectedMode()];return t.length<=1?[]:t.map(e=>({id:e,label:this.selectorRoleLabel(e),icon:this.selectorRoleIcon(e),kind:"radio",palette:this.selectorRolePalette(e),surface:"tinted",active:()=>this.selectedMode()===e,disabled:()=>this.submitting,ariaLabel:this.i18n.translateParams("demo.selector.role.show.aria",{role:this.selectorRoleLabel(e)}),context:{mode:e}}))}onPopupMenuSelect(t){if(t.control.id==="new-profile"){t.itemSelect.context&&"action"in t.itemSelect.context&&this.requestNewProfile();return}let e=t.itemSelect.context,l=e&&"mode"in e?e.mode:t.itemSelect.id;this.selectContextMode(l)}userListLoadDurationMs=3e3;openContextRequest(t){let e=++this.contextRequestToken;this.contextRequest=t,this.contextControlled=!0,this.contextSelectorSeedReady=!1,this.commit(()=>{this.open=!0,this.selectedMode.set(t.mode),this.users=t.users?.map(l=>et({},l))??[],this.loading=!0,this.loadingUserList=!1,this.loadingProgress=0,this.loadingLabel="demo.bootstrap.loading",this.loadingStage="selector",this.errorMessage="",this.submitting=!1,this.selectedUserId=""}),this.loadContextUsers(t,e,t.mode,!0)}async loadContextUsers(t,e,l,m){if(await this.waitForPopupPaint(),!!this.currentContextRequest(e))try{if(this.usersService.localModeEnabled&&!this.contextSelectorSeedReady){let C=await this.selector.seed();m?await C.ensureDemoSelectorReady(this.selectorSeedMode(t),k=>{this.currentContextRequest(e)&&this.commit(()=>{this.loadingUserList=!1,this.loadingProgress=k.percent,this.loadingLabel=k.label,this.loadingStage=k.stage})}):(this.commit(()=>{this.loadingUserList=!0,this.loadingProgress=0,this.loadingLabel=this.i18n.translateParams("demo.users.loading",{role:this.selectorRoleLabel(l).toLowerCase()}),this.loadingStage="users"}),await C.ensureDemoSelectorReady(this.selectorSeedMode(t))),this.contextSelectorSeedReady=!0,m&&await this.waitForPhaseReadyBlink()}if(!this.currentContextRequest(e))return;let y=l===t.mode?t.users?.map(C=>et({},C))??null:null;if(y||(this.commit(()=>{this.loadingUserList=!0,this.loadingProgress=0,this.loadingLabel=this.i18n.translateParams("demo.users.loading",{role:this.selectorRoleLabel(l).toLowerCase()}),this.loadingStage="users"}),y=await this.usersService.loadAvailableDemoUsers(l)),!this.currentContextRequest(e))return;this.commit(()=>{this.selectedMode.set(l),this.users=y,this.errorMessage="",this.loadingUserList=!1});let O=Pe(y,l,t);if(O!==void 0){if(!O){this.commit(()=>{this.loading=!1,this.loadingUserList=!1,this.loadingProgress=0,this.loadingLabel="demo.selector.retry",this.loadingStage="selector",this.errorMessage="demo.session.open.error"});return}this.selectContextUser(O.id,e);return}this.commit(()=>{this.loading=!1})}catch{if(!this.currentContextRequest(e))return;this.commit(()=>{this.loading=!1,this.loadingUserList=!1,this.loadingProgress=0,this.loadingLabel="demo.selector.retry",this.loadingStage="selector",this.errorMessage="demo.selector.load.error"})}}selectContextUser(t,e=this.contextRequestToken){if(!this.currentContextRequest(e))return;let l=t.trim();if(l){if(!this.usersService.localModeEnabled){this.commit(()=>{this.submitting=!0,this.selectedUserId=l,this.errorMessage=""}),this.completeContextSelection(l,this.selectedMode(),e);return}this.commit(()=>{this.submitting=!0,this.selectedUserId=l,this.loading=!0,this.loadingUserList=!1,this.loadingProgress=0,this.loadingLabel="demo.session.preparing",this.loadingStage="session",this.errorMessage=""}),this.prepareContextUser(l,this.selectedMode(),e)}}selectContextMode(t){if(!this.contextRequest)return;let e=t==="admin"||t==="operator"?t:"member";if(e===this.selectedMode()||this.submitting||!this.contextRequest.selectableModes.includes(e))return;let l=this.contextRequest,m=++this.contextRequestToken;this.commit(()=>{this.selectedMode.set(e),this.users=[],this.selectedUserId="",this.loading=!0,this.loadingUserList=!0,this.loadingProgress=0,this.loadingLabel=this.i18n.translateParams("demo.users.loading",{role:this.selectorRoleLabel(e).toLowerCase()}),this.loadingStage="users",this.errorMessage=""}),this.loadContextUsers(l,m,e,!1)}requestNewProfile(){if(!(this.loading||this.submitting)){if(this.contextRequest){this.selectContextNewProfile();return}this.newProfileRequested.emit()}}selectContextNewProfile(){if(!this.contextRequest?.onNewProfile)return;let t=this.contextRequestToken;this.commit(()=>{this.submitting=!0,this.selectedUserId="",this.loading=!1,this.loadingUserList=!1,this.loadingProgress=0,this.loadingLabel="Opening profile setup",this.loadingStage="session",this.errorMessage=""}),this.completeContextNewProfileSelection(t)}async prepareContextUser(t,e,l){if(await this.waitForPopupPaint(),!!this.currentContextRequest(l))try{let m=y=>{this.currentContextRequest(l)&&this.commit(()=>{this.loadingProgress=y.percent,this.loadingLabel=y.label,this.loadingStage=y.stage})};if(this.usersService.localModeEnabled?await(await this.selector.seed()).ensureUserReady(t,e,m):await this.usersService.prepareDemoUserSession(t,m),!this.currentContextRequest(l))return;this.commit(()=>{this.loadingProgress=100,this.loadingLabel="demo.session.ready.title",this.loadingStage="sessionReady"}),await this.waitForLoaderCompletionBeat(),await this.completeContextSelection(t,e,l)}catch{this.currentContextRequest(l)&&this.resetContextSelectionFailure("Unable to open demo session.")}}async completeContextSelection(t,e,l){let m=this.currentContextRequest(l);if(m)try{let y=await m.onSelect(t,e,this.rows.find(({user:O})=>O.id===t)?.user);if(Me(y)||!this.currentContextRequest(l))return;this.resetContextSelectionFailure(typeof y=="string"?y.trim():"demo.session.open.error")}catch{this.currentContextRequest(l)&&this.resetContextSelectionFailure("demo.session.open.error")}}async completeContextNewProfileSelection(t){let e=this.currentContextRequest(t);if(e?.onNewProfile)try{if(await e.onNewProfile(),!this.currentContextRequest(t))return;this.commit(()=>{this.submitting=!1})}catch{this.currentContextRequest(t)&&this.resetContextSelectionFailure("Unable to open profile setup.")}}newProfileAvailable(){return this.contextRequest?this.selectedMode()==="member"&&!!this.contextRequest.onNewProfile:!0}selectorSeedMode(t){return t.selectableModes.length>1?"union":t.mode}selectorRoleLabel(t){return t==="admin"?this.i18n.translate("admin.role.label"):t==="operator"?this.i18n.translate("operator"):this.i18n.translate("member")}selectorRoleIcon(t){return t==="admin"?"admin_panel_settings":t==="operator"?"dns":"person"}selectorRolePalette(t){return t==="admin"?"blue":t==="operator"?"violet":"green"}resetContextSelectionFailure(t){this.commit(()=>{this.loading=!1,this.loadingUserList=!1,this.submitting=!1,this.selectedUserId="",this.loadingProgress=0,this.loadingLabel="demo.bootstrap.loading",this.loadingStage="selector",this.errorMessage=t})}currentContextRequest(t){if(!this.open||this.contextRequestToken!==t)return null;let e=this.demoBootstrapSelectorStore.demoBootstrapSelector();return e===this.contextRequest?e:null}resetContextState(){this.contextControlled&&(this.contextRequestToken+=1,this.contextRequest=null,this.contextControlled=!1,this.contextSelectorSeedReady=!1,this.open=!1,this.loading=!1,this.loadingUserList=!1,this.loadingProgress=0,this.loadingLabel="demo.bootstrap.loading",this.loadingStage="selector",this.errorMessage="",this.submitting=!1,this.selectedUserId="",this.users=[],this.selectedMode.set("member"),this.changeDetectorRef.markForCheck())}commit(t){this.ngZone.run(()=>{t(),this.changeDetectorRef.detectChanges()})}waitForPopupPaint(){return new Promise(t=>{if(typeof window<"u"&&typeof window.requestAnimationFrame=="function"){window.requestAnimationFrame(()=>{window.requestAnimationFrame(()=>{setTimeout(t,80)})});return}setTimeout(t,80)})}waitForLoaderCompletionBeat(){return new Promise(t=>setTimeout(t,240))}waitForPhaseReadyBlink(){return new Promise(t=>setTimeout(t,500))}static \u0275fac=function(t){return new(t||g)};static \u0275cmp=(function(){let t=(i,f)=>f.user.id;function e(i,f){if(i&1){let s=D();o(0,"img",7,1),L("load",function(){z(s);let w=K(1);return R(w.classList.add("is-loaded"))})("error",function(){z(s);let w=K(1);return R(w.classList.remove("is-loaded"))}),a()}if(i&2){let s=c().url;P("src",s)}}function l(i,f){if(i&1&&(o(0,"span",5),d(1),_(2,e,2,1,"img",6),a()),i&2){let s=f.url,w=f.label,$=f.color;P("ngClass",$),n(),F(" ",w," "),n(),S(s?2:-1)}}function m(i,f){if(i&1&&(o(0,"span",17),B(1,"span",19),at(2,20),a()),i&2){c(3);let s=K(1);n(2),P("ngTemplateOutlet",s)("ngTemplateOutletContext",f)}}function y(i,f){if(i&1&&(o(0,"div",11),_(1,m,3,2,"span",17),o(2,"span",18)(3,"strong"),d(4),a(),o(5,"small"),d(6),v(7,"i18n"),a()()()),i&2){let s,w=f;n(),S((s=w.avatar)?1:-1,s),n(3),b(w.user.name),n(2),b(x(7,3,"demo.selector.selection.automatic"))}}function O(i,f){if(i&1&&B(0,"app-indicator",14),i&2){let s=c(3);P("durationMs",s.userListLoadDurationMs)}}function C(i,f){if(i&1&&B(0,"app-indicator",15),i&2){let s=c(3);P("position",s.loading?s.loadingPosition:0)}}function k(i,f){if(i&1&&(o(0,"p",16),d(1),a()),i&2){let s=c(3);n(),F("",s.progress,"%")}}function h(i,f){if(i&1&&(o(0,"div",4)(1,"div",8)(2,"div",9)(3,"p",10),d(4),v(5,"i18n"),a(),_(6,y,8,5,"div",11),o(7,"p",12),d(8),v(9,"i18n"),a(),o(10,"div",13),v(11,"i18n"),_(12,O,1,1,"app-indicator",14)(13,C,1,1,"app-indicator",15),a(),_(14,k,2,1,"p",16),a()()()),i&2){let s,w=c(2);n(4),F(" ",x(5,9,w.submitting?"demo.session.opening.title":"demo.selector.loading.title")," "),n(2),S((s=w.submitting&&w.selectedUser)?6:-1,s),n(2),b(x(9,11,w.submitting&&!w.loading?"demo.session.opening.description":w.loadingLabel)),n(2),E("aria-label",x(11,13,"demo.bootstrap.progress.aria"))("aria-valuemin",0)("aria-valuemax",100)("aria-valuenow",w.loadingUserList||!w.loading?null:w.progress),n(2),S(w.loadingUserList?12:13),n(2),S(w.loading&&!w.loadingUserList?14:-1)}}function I(i,f){if(i&1){let s=D();o(0,"div",4)(1,"div",8)(2,"div",9)(3,"p",10),d(4),v(5,"i18n"),a(),o(6,"p",12),d(7),v(8,"i18n"),a(),o(9,"button",22),L("click",function(){z(s);let w=c(3);return R(w.requestRetry())}),d(10),v(11,"i18n"),a()()()()}if(i&2){let s=c(3);n(4),b(x(5,4,"demo.selector.unavailable.title")),n(3),b(x(8,6,s.errorMessage)),n(2),P("disabled",s.submitting),n(),F(" ",x(11,8,"try.again")," ")}}function r(i,f){if(i&1&&at(0,20),i&2){c(4);let s=K(1);P("ngTemplateOutlet",s)("ngTemplateOutletContext",f)}}function p(i,f){if(i&1&&(o(0,"span",25),d(1),a()),i&2){let s=c().$implicit;n(),b(s.name)}}function u(i,f){i&1&&(o(0,"span",26),d(1),v(2,"i18n"),a()),i&2&&(n(),b(x(2,1,"new.demo.profile")))}function N(i,f){if(i&1&&(o(0,"span",29),d(1),a()),i&2){let s=c().$implicit;n(),b(s.city)}}function q(i,f){i&1&&(o(0,"span",30),d(1),v(2,"i18n"),a()),i&2&&(n(),b(x(2,1,"needs.setup")))}function j(i,f){if(i&1&&(o(0,"span",31),d(1),v(2,"i18n"),a()),i&2){let s=c().$implicit;n(),b(x(2,1,s.statusLabel))}}function dt(i,f){if(i&1){let s=D();ft(0),o(1,"button",24),L("click",function(){z(s);let w=nt(0),$=c(4);return R($.requestUserSelect(w.id))}),_(2,r,1,2,"ng-container",20),_(3,p,2,1,"span",25)(4,u,3,3,"span",26),o(5,"span",27)(6,"span"),d(7),v(8,"i18n"),a(),o(9,"span",28),d(10," \xB7 "),a(),_(11,N,2,1,"span",29)(12,q,3,3,"span",30),a(),_(13,j,3,3,"span",31),a()}if(i&2){let s,w=f.$implicit,$=c(4),Qt=vt(w.user);n(),T("demo-user-item-selected",w===$.selectedUser),P("ngClass",w.statusClass)("disabled",$.submitting)("matRippleColor","rgba(72, 111, 196, 0.16)"),E("data-user-id",Qt.id),n(),S((s=w.avatar)?2:-1,s),n(),S(w.name?3:4),n(4),b(x(8,12,w.genderLabel)),n(4),S(w.city?11:12),n(2),S(w.statusLabel?13:-1)}}function ct(i,f){if(i&1&&(o(0,"div",21),Y(1,dt,14,14,"button",23,t),a()),i&2){let s=c(3);n(),W(s.visibleUsers)}}function mt(i,f){i&1&&(o(0,"div",4)(1,"p",12),d(2),v(3,"i18n"),a()()),i&2&&(n(2),b(x(3,1,"demo.selector.empty.description")))}function ut(i,f){if(i&1&&_(0,I,12,10,"div",4)(1,ct,3,0,"div",21)(2,mt,4,3,"div",4),i&2){let s=c(2);S(s.errorMessage?0:s.visibleUsers.length>0?1:2)}}function pt(i,f){if(i&1&&(ht(0,l,3,3,"ng-template",null,0,xt),o(2,"app-popup",2)(3,"div",3),_(4,h,15,15,"div",4)(5,ut,3,1),a()()),i&2){let s=c();n(2),P("model",s.popupModel())("zIndex",2800),n(2),S(s.loading?4:5)}}return V({type:g,selectors:[["app-demo-bootstrap-selector"]],hostBindings:function(i,f){i&1&&L("keydown.escape",function(s){return f.onGlobalEscape(s)},yt)},inputs:{open:"open",loading:"loading",loadingProgress:"loadingProgress",loadingLabel:"loadingLabel",loadingStage:"loadingStage",errorMessage:"errorMessage",submitting:"submitting",users:"users",title:[1,"title"],subtitle:[1,"subtitle"],selectedUserId:"selectedUserId"},outputs:{closeRequested:"closeRequested",retryRequested:"retryRequested",userSelected:"userSelected",newProfileRequested:"newProfileRequested"},decls:1,vars:1,consts:[["portrait",""],["photo",""],[3,"model","zIndex"],["appLandingGuideSurface","landing.demo",1,"demo-user-stage"],[1,"demo-user-grid","demo-user-grid-loading"],["data-i18n-ignore","",1,"user-avatar",3,"ngClass"],["alt","","loading","lazy","decoding","async",3,"src"],["alt","","loading","lazy","decoding","async",3,"load","error","src"],[1,"demo-user-loading-shell"],[1,"demo-user-loading-copy-group"],[1,"demo-user-loading-eyebrow"],[1,"demo-user-selected-session"],[1,"demo-user-loading-copy"],["role","progressbar",1,"demo-user-progress-shell"],["kind","load-ring","state","loading",3,"durationMs"],["kind","pill-bar",3,"position"],[1,"demo-user-progress-value"],[1,"demo-user-selected-avatar-wrap"],[1,"demo-user-selected-copy"],["aria-hidden","true",1,"demo-user-selected-ring"],[3,"ngTemplateOutlet","ngTemplateOutletContext"],[1,"demo-user-grid"],["mat-flat-button","","type","button",1,"demo-user-retry-btn",3,"click","disabled"],["type","button","data-guide-field","member-card","matRipple","",1,"demo-user-item",3,"ngClass","demo-user-item-selected","disabled","matRippleColor"],["type","button","data-guide-field","member-card","matRipple","",1,"demo-user-item",3,"click","ngClass","disabled","matRippleColor"],["data-i18n-ignore","",1,"demo-user-name"],[1,"demo-user-name"],[1,"demo-user-meta"],["aria-hidden","true",1,"demo-user-meta-separator"],["data-i18n-ignore","",1,"demo-user-city"],[1,"demo-user-city"],[1,"demo-user-status-pill"]],template:function(i,f){i&1&&_(0,pt,6,3),i&2&&S(f.open?0:-1)},dependencies:[Ft,Ut,Dt,$t,Kt,Zt,Ot,Vt,ot,Nt,lt],styles:['[_nghost-%COMP%]{display:contents;font-family:var(--%NS%entry-font-family, "Nunito Sans", "Segoe UI", sans-serif)}.demo-user-stage[_ngcontent-%COMP%]{position:relative;min-height:0;height:clamp(22rem,62vh,31rem)}.demo-user-grid[_ngcontent-%COMP%]{box-sizing:border-box;height:100%;padding:.92rem 1rem 1rem;display:grid;grid-template-columns:repeat(5, minmax(0, 1fr));align-content:start;gap:.45rem;overflow-y:auto;overflow-x:hidden;min-height:0}.demo-user-grid-loading[_ngcontent-%COMP%]{grid-template-columns:minmax(0, 1fr);align-content:stretch;place-items:center;min-height:0;overflow:hidden}.demo-user-loading-copy[_ngcontent-%COMP%]{margin:0;color:var(--%NS%entry-text-muted, rgba(34, 50, 74, 0.72));font-size:.88rem;font-weight:600;text-align:center}.demo-user-loading-shell[_ngcontent-%COMP%]{width:100%;height:100%;display:grid;place-items:center;padding:1.2rem;box-sizing:border-box}.demo-user-loading-copy-group[_ngcontent-%COMP%]{width:min(100%,32rem);display:grid;gap:.75rem;justify-items:center;text-align:center}.demo-user-loading-eyebrow[_ngcontent-%COMP%]{margin:0;color:rgba(44,87,150,.78);font-size:.74rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase}.demo-user-progress-shell[_ngcontent-%COMP%]{width:min(100%,23rem)}.demo-user-progress-value[_ngcontent-%COMP%]{margin:0;color:rgba(27,50,84,.82);font-size:.8rem;font-weight:800}.demo-user-selected-session[_ngcontent-%COMP%]{display:inline-flex;align-items:center;gap:.62rem;min-width:min(100%,17rem);padding:.44rem .68rem .44rem .48rem;border:1px solid rgba(66,107,174,.22);border-radius:999px;background:linear-gradient(180deg, #ffffff 0%, #f4f8ff 100%);box-shadow:0 10px 22px rgba(20,40,72,.1)}.demo-user-selected-avatar-wrap[_ngcontent-%COMP%]{position:relative;width:44px;height:44px;display:inline-grid;place-items:center;flex:0 0 auto}.demo-user-selected-avatar-wrap[_ngcontent-%COMP%]   .user-avatar[_ngcontent-%COMP%]{width:36px;height:36px;font-size:.84rem;position:relative;z-index:1}.demo-user-selected-ring[_ngcontent-%COMP%]{position:absolute;inset:0;border-radius:50%;border:2px solid rgba(66,116,202,.16);border-top-color:rgba(66,116,202,.82);animation:_ngcontent-%COMP%_demo-user-selected-ring-spin .9s linear infinite}.demo-user-selected-copy[_ngcontent-%COMP%]{display:grid;gap:.06rem;text-align:left}.demo-user-selected-copy[_ngcontent-%COMP%]   strong[_ngcontent-%COMP%]{color:var(--%NS%entry-text-main, #22324a);font-size:.88rem;line-height:1.1}.demo-user-selected-copy[_ngcontent-%COMP%]   small[_ngcontent-%COMP%]{color:rgba(44,87,150,.78);font-size:.72rem;font-weight:800;line-height:1.1}.demo-user-retry-btn[_ngcontent-%COMP%]{min-width:8.5rem;border-radius:999px}.demo-user-item[_ngcontent-%COMP%]{position:relative;overflow:hidden;height:5rem;border:1px solid var(--%NS%entry-line, rgba(23, 33, 54, 0.12));border-radius:12px;background:#fff;padding:.55rem;cursor:pointer;display:grid;grid-template-columns:38px minmax(0, 1fr);grid-template-rows:auto auto;column-gap:.58rem;row-gap:.08rem;align-content:center;align-items:center;text-align:left;transition:transform .16s ease,box-shadow .16s ease,border-color .16s ease}.demo-user-item[_ngcontent-%COMP%]:hover{transform:translateY(-1px);box-shadow:0 10px 18px rgba(13,27,57,.08)}.demo-user-item[_ngcontent-%COMP%]:disabled{cursor:default}.demo-user-item-selected[_ngcontent-%COMP%]{border-color:rgba(63,112,203,.48);background:linear-gradient(180deg, #f9fbff 0%, #edf4ff 100%);box-shadow:inset 3px 0 0 rgba(63,112,203,.85)}.demo-user-item.demo-user-item-blocked[_ngcontent-%COMP%]{border-color:rgba(181,59,72,.35);background:linear-gradient(180deg, #fff6f6 0%, #fde9e9 100%)}.demo-user-item.demo-user-item-deleted[_ngcontent-%COMP%]{border-color:rgba(97,105,118,.34);background:linear-gradient(180deg, #f7f8fa 0%, #e9edf2 100%)}.demo-user-item.demo-user-item-new[_ngcontent-%COMP%]{border-color:rgba(38,130,97,.38);background:linear-gradient(180deg, #f7fffb 0%, #e8f8ef 100%)}.demo-user-item.demo-user-item-location[_ngcontent-%COMP%]{border-color:rgba(181,116,28,.35);background:linear-gradient(180deg, #fffcf6 0%, #fff1d9 100%)}.demo-user-item[_ngcontent-%COMP%]   .user-avatar[_ngcontent-%COMP%], .demo-user-item[_ngcontent-%COMP%]   .demo-user-name[_ngcontent-%COMP%], .demo-user-item[_ngcontent-%COMP%]   .demo-user-meta[_ngcontent-%COMP%]{position:relative;z-index:1}.demo-user-item[_ngcontent-%COMP%]   .user-avatar[_ngcontent-%COMP%]{grid-column:1;grid-row:1/span 2;align-self:center}.demo-user-item[_ngcontent-%COMP%]   .demo-user-name[_ngcontent-%COMP%]{grid-column:2;grid-row:1;align-self:end;min-width:0}.demo-user-item[_ngcontent-%COMP%]   .demo-user-meta[_ngcontent-%COMP%]{grid-column:2;grid-row:2;align-self:start;min-width:0}.user-avatar[_ngcontent-%COMP%]{position:relative;width:38px;height:38px;flex:0 0 38px;border-radius:50%;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;color:#fff;font-size:.9rem;font-weight:800}.user-avatar[_ngcontent-%COMP%]   img[_ngcontent-%COMP%]{position:absolute;inset:0;opacity:0;display:block;width:100%;height:100%;object-fit:cover;object-position:center}.user-avatar[_ngcontent-%COMP%]   img.is-loaded[_ngcontent-%COMP%]{opacity:1}.user-avatar.user-color-woman[_ngcontent-%COMP%]{background:linear-gradient(180deg, #ff87b7 0%, #ec4b93 100%)}.user-avatar.user-color-man[_ngcontent-%COMP%]{background:linear-gradient(180deg, #74a2ff 0%, #3968d8 100%)}.user-avatar.user-color-setup[_ngcontent-%COMP%]{background:linear-gradient(180deg, #78d4b8 0%, #2a8f73 100%)}.demo-user-name[_ngcontent-%COMP%]{font-size:.86rem;font-weight:700;color:var(--%NS%entry-text-main, #22324a)}.demo-user-meta[_ngcontent-%COMP%]{font-size:.74rem;color:var(--%NS%entry-text-muted, rgba(34, 50, 74, 0.72))}.demo-user-status-pill[_ngcontent-%COMP%]{position:absolute;top:.48rem;right:.5rem;z-index:1;padding:.16rem .44rem;border-radius:999px;font-size:.66rem;font-weight:800;text-transform:uppercase;letter-spacing:0}.demo-user-item-blocked[_ngcontent-%COMP%]   .demo-user-status-pill[_ngcontent-%COMP%]{background:#b53b48;color:#fff}.demo-user-item-deleted[_ngcontent-%COMP%]   .demo-user-status-pill[_ngcontent-%COMP%]{background:#657080;color:#fff}.demo-user-item-new[_ngcontent-%COMP%]   .demo-user-status-pill[_ngcontent-%COMP%]{background:#268261;color:#fff}.demo-user-item-location[_ngcontent-%COMP%]   .demo-user-status-pill[_ngcontent-%COMP%]{background:#9b6014;color:#fff}@media(max-width: 760px){.demo-user-stage[_ngcontent-%COMP%]{height:100%}.demo-user-grid[_ngcontent-%COMP%]{grid-template-columns:repeat(2, minmax(0, 1fr));padding-bottom:calc(1rem + env(safe-area-inset-bottom))}.demo-user-grid-loading[_ngcontent-%COMP%]{grid-template-columns:minmax(0, 1fr);justify-items:center;align-items:center}.demo-user-loading-shell[_ngcontent-%COMP%]{padding:max(1.2rem,env(safe-area-inset-top)) 1.4rem max(1.2rem + env(safe-area-inset-bottom),1.2rem)}.demo-user-loading-copy-group[_ngcontent-%COMP%]{width:min(100%,24rem)}.demo-user-progress-shell[_ngcontent-%COMP%]{width:min(100%,18.5rem);margin-inline:auto}}@keyframes _ngcontent-%COMP%_demo-user-selected-ring-spin{to{transform:rotate(360deg)}}'],changeDetection:1})})()}return g})(),Ke=Object.freeze({__proto__:null,DemoBootstrapSelectorComponent:Ze}),Je=(()=>{class g{open=!1;busy=!1;isMobileView=!1;statusMessage="";closeRequested=new Z;authRequested=new Z;authStep="providers";emailMode="sign-in";email="";password=H("");passwordStrengthSegments=[1,2,3,4];passwordState=U(()=>this.checkPassword(this.password()));passwordConfirmation="";passwordVisible=!1;passwordConfirmationVisible=!1;emailError="";googleTermsUrl="https://policies.google.com/terms";facebookTermsUrl="https://www.facebook.com/legal/terms";requestClose(){this.closeRequested.emit()}requestProvider(t){this.emailError="",this.authRequested.emit({provider:t})}openEmail(){this.busy||(this.authStep="email",this.emailMode="sign-in",this.emailError="")}backToProviders(){this.busy||(this.authStep="providers",this.emailError="")}togglePasswordVisibility(){this.passwordVisible=!this.passwordVisible}togglePasswordConfirmationVisibility(){this.passwordConfirmationVisible=!this.passwordConfirmationVisible}setEmailMode(t){this.busy||(this.emailMode=t,this.emailError="",t==="sign-in"&&(this.passwordConfirmation=""))}requestEmail(){if(this.busy)return;let t=this.email.trim();if(!this.isValidEmail(t)){this.emailError="firebase.auth.error.email.invalid";return}let e=this.password();if(this.emailMode==="sign-in"&&e.length<6){this.emailError="firebase.auth.error.password.minimum";return}if(this.emailMode==="create"&&!this.passwordState().valid){this.emailError="firebase.auth.error.password.rules";return}if(this.emailMode==="create"&&e!==this.passwordConfirmation){this.emailError="firebase.auth.error.password.mismatch";return}this.emailError="",this.authRequested.emit({provider:"email",emailMode:this.emailMode,email:t,password:e})}checkPassword(t){let e=t.length>=8,l=/\d/.test(t),m=!1,y=!1;for(let h of t)if(h.toLocaleLowerCase("en-US")!==h.toLocaleUpperCase("en-US")?m=!0:/\d/.test(h)||(y=!0),m&&y)break;let O=Number(e)+ +(t.length>=12)+Number(/[a-z]/.test(t)&&/[A-Z]/.test(t))+Number(l)+Number(/[^A-Za-z0-9]/.test(t)),C=t?Math.min(4,Math.max(1,O)):0,k=["password.strength","password.strength.weak","password.strength.basic","good","password.strength.strong"][C];return{minimumLength:e,number:l,letter:m,symbol:y,valid:e&&m&&l,level:C,text:k}}isValidEmail(t){return X.isEmail(t)}static \u0275fac=function(t){return new(t||g)};static \u0275cmp=(function(){function t(h,I){if(h&1&&(o(0,"p",6),d(1),v(2,"i18n"),a()),h&2){let r=c(2);n(),b(x(2,1,r.statusMessage))}}function e(h,I){if(h&1){let r=D();o(0,"div",7)(1,"button",8),L("click",function(){z(r);let p=c(2);return R(p.requestProvider("google"))}),o(2,"span",9)(3,"span",10),d(4,"G"),a()(),o(5,"span"),d(6),v(7,"i18n"),a()(),o(8,"button",11),v(9,"i18n"),o(10,"span",12),d(11,"f"),a(),o(12,"span"),d(13),v(14,"i18n"),a(),o(15,"span",13),d(16),v(17,"i18n"),a()(),o(18,"button",14),L("click",function(){z(r);let p=c(2);return R(p.openEmail())}),o(19,"span",15)(20,"mat-icon"),d(21,"mail"),a()(),o(22,"span"),d(23),v(24,"i18n"),a()(),o(25,"p",16),d(26),v(27,"i18n"),o(28,"a",17),d(29,"Google"),a(),d(30),v(31,"i18n"),o(32,"a",17),d(33,"Meta/Facebook"),a(),d(34),v(35,"i18n"),a()()}if(h&2){let r=c(2);n(),P("disabled",r.busy)("matRippleColor","rgba(66, 133, 244, 0.12)"),n(5),b(x(7,14,r.busy?"connecting":"continue.with.google")),n(2),E("title",x(9,16,"facebook.login.coming.soon")),n(5),b(x(14,18,"continue.with.facebook")),n(3),b(x(17,20,"coming.soon")),n(2),P("disabled",r.busy)("matRippleColor","rgba(54, 74, 104, 0.12)"),n(5),b(x(24,22,"continue.with.email")),n(3),F(" ",x(27,24,"firebase.auth.provider.terms.prefix")," "),n(2),P("href",r.googleTermsUrl,Bt),n(2),F(" ",x(31,26,"and")," "),n(2),P("href",r.facebookTermsUrl,Bt),n(2),F(" ",x(35,28,"firebase.auth.provider.terms.suffix")," ")}}function l(h,I){if(h&1&&B(0,"span"),h&2){let r=I.$implicit;c();let p=nt(31);T("active",r<=p.level)}}function m(h,I){if(h&1&&(o(0,"ul",29),v(1,"i18n"),o(2,"li")(3,"mat-icon"),d(4),a(),o(5,"span"),d(6),v(7,"i18n"),a()(),o(8,"li")(9,"mat-icon"),d(10),a(),o(11,"span"),d(12),v(13,"i18n"),a()(),o(14,"li")(15,"mat-icon"),d(16),a(),o(17,"span"),d(18),v(19,"i18n"),a()(),o(20,"li")(21,"mat-icon"),d(22),a(),o(23,"span"),d(24),v(25,"i18n"),a()(),o(26,"li")(27,"mat-icon"),d(28),a(),o(29,"span"),d(30),v(31,"i18n"),a()()()),h&2){c();let r=nt(31),p=c(2);E("aria-label",x(1,21,"password.rules")),n(2),T("met",r.minimumLength),n(2),b(r.minimumLength?"check_circle":"radio_button_unchecked"),n(2),b(x(7,23,"password.minimum.8")),n(2),T("met",r.letter),n(2),b(r.letter?"check_circle":"radio_button_unchecked"),n(2),b(x(13,25,"password.letter")),n(2),T("met",r.number),n(2),b(r.number?"check_circle":"radio_button_unchecked"),n(2),b(x(19,27,"password.number")),n(2),T("met",r.symbol),n(2),b(r.symbol?"check_circle":"radio_button_unchecked"),n(2),b(x(25,29,"password.symbol.optional"));let u=p.passwordConfirmation.length>0&&p.passwordConfirmation===p.password();n(2),T("met",u),n(2),b(u?"check_circle":"radio_button_unchecked"),n(2),b(x(31,31,"passwords.match"))}}function y(h,I){if(h&1){let r=D();o(0,"label")(1,"span"),d(2),v(3,"i18n"),a(),o(4,"span",23)(5,"input",32),wt(),_t("ngModelChange",function(p){z(r);let u=c(3);return Mt(u.passwordConfirmation,p)||(u.passwordConfirmation=p),R(p)}),a(),o(6,"button",25),v(7,"i18n"),L("click",function(){z(r);let p=c(3);return R(p.togglePasswordConfirmationVisibility())}),o(8,"mat-icon"),d(9),a()()()()}if(h&2){let r=c(3);n(2),b(x(3,7,"confirm.password")),n(3),P("type",r.passwordConfirmationVisible?"text":"password")("disabled",r.busy),Ct("ngModel",r.passwordConfirmation),Pt(),n(),P("disabled",r.busy),E("aria-label",x(7,9,r.passwordConfirmationVisible?"hide.password":"show.password")),n(3),b(r.passwordConfirmationVisible?"visibility_off":"visibility")}}function O(h,I){if(h&1&&(o(0,"p",30),d(1),v(2,"i18n"),a()),h&2){let r=c(3);n(),b(x(2,1,r.emailError))}}function C(h,I){if(h&1){let r=D();o(0,"button",18),L("click",function(){z(r);let p=c(2);return R(p.backToProviders())}),o(1,"mat-icon"),d(2,"arrow_back"),a(),o(3,"span"),d(4),v(5,"i18n"),a()(),o(6,"form",19),L("submit",function(p){z(r);let u=c(2);return p.preventDefault(),R(u.requestEmail())}),o(7,"div",20),v(8,"i18n"),o(9,"button",21),L("click",function(){z(r);let p=c(2);return R(p.setEmailMode("sign-in"))}),d(10),v(11,"i18n"),a(),o(12,"button",21),L("click",function(){z(r);let p=c(2);return R(p.setEmailMode("create"))}),d(13),v(14,"i18n"),a()(),o(15,"label")(16,"span"),d(17),v(18,"i18n"),a(),o(19,"input",22),wt(),_t("ngModelChange",function(p){z(r);let u=c(2);return Mt(u.email,p)||(u.email=p),R(p)}),a()(),o(20,"label")(21,"span"),d(22),v(23,"i18n"),a(),o(24,"span",23)(25,"input",24),v(26,"i18n"),wt(),_t("ngModelChange",function(p){z(r);let u=c(2);return Mt(u.password,p)||(u.password=p),R(p)}),a(),o(27,"button",25),v(28,"i18n"),L("click",function(){z(r);let p=c(2);return R(p.togglePasswordVisibility())}),o(29,"mat-icon"),d(30),a()()()(),ft(31),o(32,"div",26),v(33,"i18n"),o(34,"div",27),Y(35,l,1,2,"span",28,St),a(),o(37,"span"),d(38),v(39,"i18n"),a()(),_(40,m,32,33,"ul",29),_(41,y,10,11,"label"),_(42,O,3,3,"p",30),o(43,"button",31)(44,"mat-icon"),d(45,"mail"),a(),o(46,"span"),d(47),v(48,"i18n"),a()()()}if(h&2){let r=c(2);P("disabled",r.busy),n(4),b(x(5,41,"all.login.methods")),n(3),E("aria-label",x(8,43,"email.login.mode")),n(2),T("active",r.emailMode==="sign-in"),P("disabled",r.busy),E("aria-selected",r.emailMode==="sign-in"),n(),F(" ",x(11,45,"login")," "),n(2),T("active",r.emailMode==="create"),P("disabled",r.busy),E("aria-selected",r.emailMode==="create"),n(),F(" ",x(14,47,"create")," "),n(4),b(x(18,49,"email")),n(2),P("disabled",r.busy),Ct("ngModel",r.email),Pt(),n(3),b(x(23,51,"password")),n(3),P("type",r.passwordVisible?"text":"password")("autocomplete",r.emailMode==="create"?"new-password":"current-password")("placeholder",x(26,53,r.emailMode==="create"?"firebase.auth.password.create.placeholder":"password"))("disabled",r.busy),Ct("ngModel",r.password),Pt(),n(2),P("disabled",r.busy),E("aria-label",x(28,55,r.passwordVisible?"hide.password":"show.password")),n(3),b(r.passwordVisible?"visibility_off":"visibility"),n();let p=vt(r.passwordState());n(),T("level-1",p.level===1)("level-2",p.level===2)("level-3",p.level===3)("level-4",p.level===4),E("aria-label",x(33,58,p.text)),n(3),W(r.passwordStrengthSegments),n(3),b(x(39,60,p.text)),n(2),S(r.emailMode==="create"?40:-1),n(),S(r.emailMode==="create"?41:-1),n(),S(r.emailError?42:-1),n(),P("disabled",r.busy)("matRippleColor","rgba(255, 255, 255, 0.22)"),n(4),b(x(48,62,r.busy?"connecting":r.emailMode==="create"?"create.account":"login"))}}function k(h,I){if(h&1){let r=D();o(0,"section",0)(1,"div",1),L("click",function(){z(r);let p=c();return R(p.requestClose())}),a(),o(2,"div",2),L("click",function(p){return p.stopPropagation()}),o(3,"div",3)(4,"h2"),d(5),v(6,"i18n"),a(),o(7,"button",4),v(8,"i18n"),L("click",function(){z(r);let p=c();return R(p.requestClose())}),o(9,"mat-icon",5),d(10,"close"),a()()(),_(11,t,3,3,"p",6),_(12,e,36,30,"div",7)(13,C,49,64),a()()}if(h&2){let r=c();n(2),T("mobile-fullscreen",r.isMobileView),n(3),b(x(6,7,"login")),n(2),P("matRippleColor","rgba(41, 78, 128, 0.12)"),E("aria-label",x(8,9,"close.login.popup")),n(4),S(r.statusMessage?11:-1),n(),S(r.authStep==="providers"?12:13)}}return V({type:g,selectors:[["app-entry-firebase-auth-popup"]],inputs:{open:"open",busy:"busy",isMobileView:"isMobileView",statusMessage:"statusMessage"},outputs:{closeRequested:"closeRequested",authRequested:"authRequested"},decls:1,vars:1,consts:[[1,"firebase-auth-overlay"],[1,"firebase-auth-backdrop",3,"click"],["appLandingGuideSurface","landing.auth",1,"firebase-auth-panel",3,"click"],[1,"firebase-auth-header"],["type","button","matRipple","",1,"popup-close",3,"click","matRippleColor"],["aria-hidden","true"],["role","status",1,"firebase-auth-status"],["data-guide-field","providers",1,"firebase-auth-provider-list"],["type","button","matRipple","",1,"firebase-auth-provider-btn","google",3,"click","disabled","matRippleColor"],["aria-hidden","true",1,"firebase-auth-brand-mark","google-mark"],[1,"google-mark-letter"],["type","button","disabled","","aria-disabled","true",1,"firebase-auth-provider-btn","facebook","coming-soon"],["aria-hidden","true",1,"firebase-auth-brand-mark","facebook-mark"],[1,"firebase-auth-provider-badge"],["type","button","matRipple","",1,"firebase-auth-provider-btn","email",3,"click","disabled","matRippleColor"],["aria-hidden","true",1,"firebase-auth-brand-mark","email-mark"],[1,"firebase-auth-provider-terms"],["target","_blank","rel","noopener noreferrer",3,"href"],["type","button","data-motion","none",1,"firebase-auth-back-btn",3,"click","disabled"],[1,"firebase-auth-email-form",3,"submit"],["data-guide-field","account-mode","role","tablist",1,"firebase-auth-email-tabs"],["type","button","role","tab","data-motion","none",3,"click","disabled"],["type","email","name","email","data-guide-field","email","autocomplete","email",3,"ngModelChange","disabled","ngModel"],[1,"firebase-auth-password-control"],["name","password","data-guide-field","password",3,"ngModelChange","type","autocomplete","placeholder","disabled","ngModel"],["type","button","data-motion","none",1,"firebase-auth-password-toggle",3,"click","disabled"],[1,"firebase-password-strength"],["aria-hidden","true",1,"firebase-password-strength-lines"],[3,"active"],["data-guide-field","password-rules",1,"firebase-password-rules"],[1,"firebase-auth-error"],["type","submit","data-guide-field","submit","matRipple","",1,"firebase-auth-main-btn",3,"disabled","matRippleColor"],["name","passwordConfirmation","data-guide-field","confirmation","autocomplete","new-password",3,"ngModelChange","type","disabled","ngModel"]],template:function(h,I){h&1&&_(0,k,14,11,"section",0),h&2&&S(I.open?0:-1)},dependencies:[Ft,Oe,Ne,ke,ze,Re,Le,Ie,Ot,Vt,rt,st,lt],styles:['.popup-close[_ngcontent-%COMP%]{flex:0 0 auto;width:34px;height:34px;min-width:34px;min-height:34px;border:1px solid rgba(47,86,139,.2);border-radius:50%;background:rgba(255,255,255,.92);color:rgba(38,67,105,.92);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0;line-height:0;box-sizing:border-box;box-shadow:0 8px 18px rgba(37,62,95,.12);--%NS%mdc-icon-button-state-layer-size: 34px}.popup-close[_ngcontent-%COMP%]   .mat-icon[_ngcontent-%COMP%]{display:inline-flex;align-items:center;justify-content:center;width:21px;height:21px;font-size:21px;line-height:21px;margin:0}.popup-close[_ngcontent-%COMP%]:not(:disabled):not([aria-disabled=true]):hover{border-color:rgba(47,86,139,.32);background:#fff;color:rgba(24,50,84,.98)}.popup-close[_ngcontent-%COMP%]:not(:disabled):not([aria-disabled=true]):active{background:rgba(239,245,252,.96)}.popup-close[_ngcontent-%COMP%]:focus-visible{outline:2px solid rgba(61,108,186,.35);outline-offset:1px}.popup-close[_ngcontent-%COMP%]:disabled, .popup-close[aria-disabled=true][_ngcontent-%COMP%]{opacity:.56;cursor:default}[_nghost-%COMP%]{display:block;font-family:var(--%NS%entry-font-family, "Nunito Sans", "Segoe UI", sans-serif);--%NS%interactive-hover-lift: 0px;--%NS%interactive-hover-scale: 1;--%NS%interactive-press-scale: 1}.firebase-auth-overlay[_ngcontent-%COMP%]{position:fixed;inset:0;z-index:2850;display:flex;align-items:center;justify-content:center;padding:1rem}.firebase-auth-backdrop[_ngcontent-%COMP%]{position:absolute;inset:0;background:rgba(11,21,39,.72)}.firebase-auth-panel[_ngcontent-%COMP%]{position:relative;z-index:1;width:min(480px,100vw - 1.2rem);border-radius:14px;background:#fff;padding:.88rem;display:flex;flex-direction:column;gap:.7rem}.firebase-auth-panel[_ngcontent-%COMP%], .firebase-auth-panel[_ngcontent-%COMP%]   *[_ngcontent-%COMP%]{box-sizing:border-box}.firebase-auth-header[_ngcontent-%COMP%]{display:flex;align-items:center;justify-content:space-between;gap:.5rem}.firebase-auth-header[_ngcontent-%COMP%]   h2[_ngcontent-%COMP%]{margin:0;font-size:1.12rem;color:var(--%NS%entry-text-main, #22324a)}.firebase-auth-provider-list[_ngcontent-%COMP%]{display:flex;flex-direction:column;gap:.55rem}.firebase-auth-provider-btn[_ngcontent-%COMP%]{width:100%;min-height:44px;border:1px solid rgba(44,74,121,.18);border-radius:8px;background:#fff;color:rgba(32,52,84,.96);font-size:.88rem;font-weight:800;display:inline-flex;align-items:center;justify-content:flex-start;gap:.62rem;padding:0 .78rem;cursor:pointer}.firebase-auth-provider-btn.google[_ngcontent-%COMP%]{border-color:rgba(66,133,244,.34);background:#fff;color:#26374f}.firebase-auth-provider-btn.facebook[_ngcontent-%COMP%]{background:#1877f2;border-color:#1877f2;color:#fff}.firebase-auth-provider-btn.email[_ngcontent-%COMP%]{background:#f4f7fb;color:#27364d}.firebase-auth-provider-btn.coming-soon[_ngcontent-%COMP%]{background:rgba(24,119,242,.12);border-color:rgba(24,119,242,.22);color:rgba(28,69,126,.78);cursor:not-allowed}.firebase-auth-provider-btn[_ngcontent-%COMP%]:disabled, .firebase-auth-email-form[_ngcontent-%COMP%]   input[_ngcontent-%COMP%]:disabled{opacity:.68;cursor:default}.firebase-auth-provider-btn.coming-soon[_ngcontent-%COMP%]:disabled{opacity:1;cursor:not-allowed}.firebase-auth-brand-mark[_ngcontent-%COMP%]{flex:0 0 auto;width:24px;height:24px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:.95rem;font-weight:900;line-height:1}.google-mark[_ngcontent-%COMP%]{position:relative;overflow:hidden;background:conic-gradient(#4285f4 0 25%, #34a853 0 50%, #fbbc05 0 75%, #ea4335 0 100%);border:0;color:#4285f4}.google-mark[_ngcontent-%COMP%]::before{content:"";position:absolute;inset:3px;border-radius:inherit;background:#fff}.google-mark-letter[_ngcontent-%COMP%]{position:relative;z-index:1;font-size:.92rem;font-weight:950}.facebook-mark[_ngcontent-%COMP%]{background:#1877f2;color:#fff;font-family:Arial,sans-serif;font-size:1.2rem}.email-mark[_ngcontent-%COMP%]{background:#e5ebf4;color:#33445e}.email-mark[_ngcontent-%COMP%]   .mat-icon[_ngcontent-%COMP%]{width:16px;height:16px;font-size:16px;line-height:16px}.firebase-auth-provider-badge[_ngcontent-%COMP%]{margin-left:auto;border-radius:999px;background:rgba(255,255,255,.72);color:rgba(23,72,136,.88);padding:.15rem .42rem;font-size:.66rem;font-weight:900;line-height:1;white-space:nowrap}.firebase-auth-provider-terms[_ngcontent-%COMP%]{margin:.12rem 0 0;color:rgba(54,67,90,.68);font-size:.72rem;font-weight:750;line-height:1.35}.firebase-auth-provider-terms[_ngcontent-%COMP%]   a[_ngcontent-%COMP%]{color:rgba(28,86,168,.96);font-weight:900;text-decoration:none}.firebase-auth-provider-terms[_ngcontent-%COMP%]   a[_ngcontent-%COMP%]:hover{text-decoration:underline}.firebase-auth-divider[_ngcontent-%COMP%]{min-height:1px;display:flex;align-items:center;gap:.55rem;color:rgba(34,50,74,.6);font-size:.74rem;font-weight:800;text-transform:uppercase}.firebase-auth-divider[_ngcontent-%COMP%]::before, .firebase-auth-divider[_ngcontent-%COMP%]::after{content:"";flex:1 1 0;height:1px;background:rgba(44,74,121,.16)}.firebase-auth-back-btn[_ngcontent-%COMP%]{align-self:flex-start;min-height:30px;border:0;background:rgba(0,0,0,0);color:rgba(39,73,121,.88);font:inherit;font-size:.8rem;font-weight:800;display:inline-flex;align-items:center;gap:.24rem;cursor:pointer;padding:0}.firebase-auth-back-btn[_ngcontent-%COMP%]   .mat-icon[_ngcontent-%COMP%]{width:18px;height:18px;font-size:18px;line-height:18px}.firebase-auth-email-form[_ngcontent-%COMP%]{display:flex;flex-direction:column;gap:.55rem}.firebase-auth-email-tabs[_ngcontent-%COMP%]{display:grid;grid-template-columns:repeat(2, minmax(0, 1fr));gap:0;border:1px solid rgba(44,74,121,.18);border-radius:9px;background:#edf3fb;padding:3px}.firebase-auth-email-tabs[_ngcontent-%COMP%]   button[_ngcontent-%COMP%]{min-height:34px;border:0;border-radius:7px;background:rgba(0,0,0,0);color:rgba(49,66,93,.76);font:inherit;font-size:.82rem;font-weight:850;cursor:pointer}.firebase-auth-email-tabs[_ngcontent-%COMP%]   button.active[_ngcontent-%COMP%]{background:#fff;color:rgba(28,52,87,.98);box-shadow:0 8px 20px rgba(37,72,120,.12)}.firebase-auth-email-tabs[_ngcontent-%COMP%]   button[_ngcontent-%COMP%]:disabled{cursor:default;opacity:.7}.firebase-auth-status[_ngcontent-%COMP%]{margin:0;border-radius:8px;background:#eef6ff;color:#1f4e7a;padding:.58rem .66rem;font-size:.78rem;font-weight:800;line-height:1.25}.firebase-auth-email-form[_ngcontent-%COMP%]   label[_ngcontent-%COMP%]{display:flex;flex-direction:column;gap:.28rem;color:rgba(34,50,74,.72);font-size:.74rem;font-weight:800}.firebase-auth-email-form[_ngcontent-%COMP%]   input[_ngcontent-%COMP%]{width:100%;min-height:38px;border-radius:8px;border:1px solid rgba(44,74,121,.22);background:#fff;color:rgba(34,50,74,.98);padding:0 .72rem;font:inherit}.firebase-auth-email-form[_ngcontent-%COMP%]   input[_ngcontent-%COMP%]:focus{outline:2px solid rgba(61,108,186,.24);border-color:rgba(61,108,186,.44)}.firebase-auth-password-control[_ngcontent-%COMP%]{position:relative;display:block;width:100%}.firebase-auth-password-control[_ngcontent-%COMP%]   input[_ngcontent-%COMP%]{width:100%;padding-right:2.65rem}.firebase-auth-password-toggle[_ngcontent-%COMP%]{position:absolute;right:.32rem;top:50%;width:32px;height:32px;transform:translateY(-50%);border:0;border-radius:999px;background:rgba(0,0,0,0);color:rgba(38,61,94,.72);display:inline-flex;align-items:center;justify-content:center;cursor:pointer}.firebase-auth-password-toggle[_ngcontent-%COMP%]:hover{background:rgba(44,74,121,.08);color:rgba(29,52,86,.96);transform:translateY(-50%)}.firebase-auth-password-toggle[_ngcontent-%COMP%]:active, .firebase-auth-password-toggle[_ngcontent-%COMP%]:focus{transform:translateY(-50%)}.firebase-auth-password-toggle[_ngcontent-%COMP%]:disabled{cursor:default;opacity:.7}.firebase-auth-password-toggle[_ngcontent-%COMP%]   .mat-icon[_ngcontent-%COMP%]{width:18px;height:18px;font-size:18px;line-height:18px}.firebase-password-strength[_ngcontent-%COMP%]{display:grid;grid-template-columns:minmax(0, 1fr) auto;align-items:center;gap:.55rem;margin-top:-0.28rem;color:rgba(61,75,99,.62);font-size:.68rem;font-weight:850}.firebase-password-strength-lines[_ngcontent-%COMP%]{display:grid;grid-template-columns:repeat(4, minmax(0, 1fr));gap:.28rem}.firebase-password-strength-lines[_ngcontent-%COMP%]   span[_ngcontent-%COMP%]{height:4px;border-radius:999px;background:rgba(44,74,121,.16)}.firebase-password-strength-lines[_ngcontent-%COMP%]   span.active[_ngcontent-%COMP%]{background:#9aa7b8}.firebase-password-strength.level-1[_ngcontent-%COMP%]{color:#a43b45}.firebase-password-strength.level-1[_ngcontent-%COMP%]   .firebase-password-strength-lines[_ngcontent-%COMP%]   span.active[_ngcontent-%COMP%]{background:#d94d5a}.firebase-password-strength.level-2[_ngcontent-%COMP%]{color:#9a641b}.firebase-password-strength.level-2[_ngcontent-%COMP%]   .firebase-password-strength-lines[_ngcontent-%COMP%]   span.active[_ngcontent-%COMP%]{background:#e39b30}.firebase-password-strength.level-3[_ngcontent-%COMP%]{color:#286f80}.firebase-password-strength.level-3[_ngcontent-%COMP%]   .firebase-password-strength-lines[_ngcontent-%COMP%]   span.active[_ngcontent-%COMP%]{background:#42a9bd}.firebase-password-strength.level-4[_ngcontent-%COMP%]{color:#22744d}.firebase-password-strength.level-4[_ngcontent-%COMP%]   .firebase-password-strength-lines[_ngcontent-%COMP%]   span.active[_ngcontent-%COMP%]{background:#31a66a}.firebase-password-rules[_ngcontent-%COMP%]{display:flex;flex-wrap:wrap;gap:.34rem;margin:-0.1rem 0 0;padding:0;list-style:none}.firebase-password-rules[_ngcontent-%COMP%]   li[_ngcontent-%COMP%]{min-height:24px;border-radius:999px;background:rgba(44,74,121,.07);color:rgba(49,66,93,.7);display:inline-flex;align-items:center;gap:.24rem;padding:0 .48rem 0 .34rem;font-size:.68rem;font-weight:850}.firebase-password-rules[_ngcontent-%COMP%]   li.met[_ngcontent-%COMP%]{background:rgba(49,166,106,.12);color:#22744d}.firebase-password-rules[_ngcontent-%COMP%]   .mat-icon[_ngcontent-%COMP%]{width:14px;height:14px;font-size:14px;line-height:14px}.firebase-auth-error[_ngcontent-%COMP%]{margin:0;color:#9f2f35;font-size:.76rem;font-weight:700}.firebase-auth-main-btn[_ngcontent-%COMP%]{position:relative;overflow:hidden;min-height:42px;border:1px solid rgba(34,96,176,.42);border-radius:12px;background:linear-gradient(180deg, #4f8fdf 0%, #3e79c4 100%);color:#fff;font-size:.88rem;font-weight:700;display:inline-flex;align-items:center;justify-content:center;gap:.4rem;cursor:pointer}.firebase-auth-main-btn[_ngcontent-%COMP%]:disabled{opacity:.76;cursor:default}.firebase-auth-main-btn[_ngcontent-%COMP%]   .mat-icon[_ngcontent-%COMP%]{width:18px;height:18px;font-size:18px;line-height:18px}.firebase-auth-main-btn[_ngcontent-%COMP%]   .mat-icon[_ngcontent-%COMP%], .firebase-auth-main-btn[_ngcontent-%COMP%]   span[_ngcontent-%COMP%]{position:relative;z-index:1}@media(max-width: 760px){.firebase-auth-overlay[_ngcontent-%COMP%]{padding:0}.firebase-auth-panel.mobile-fullscreen[_ngcontent-%COMP%]{width:100vw;height:100%;max-height:100%;overflow-y:auto;max-width:100vw;border-radius:0;padding:max(.52rem,env(safe-area-inset-top, 0px)) .9rem 1rem}}'],changeDetection:1})})()}return g})(),Qe=Object.freeze({__proto__:null,EntryFirebaseAuthPopupComponent:Je}),Xe=(()=>{class g{store=A(qe);i18n=A(kt);privacyVersion=A(Ae).activeVersionLabel;helpOpen=H(!1);actionModel={actionSizing:"content"};browserActions=[{id:"open-browser",icon:"open_in_browser",layout:"action",label:"app.setup.open.browser",palette:"blue"}];privacyActions=U(()=>{let t=this.store.privacyMissing(),e=this.privacyVersion();return[{id:"privacy",icon:"policy",layout:"pill",label:"privacy",palette:t?"blue":"green",counter:e||(t?1:null),counterPalette:t?"red":"violet",disabled:this.store.actionPending()}]});loginActions=U(()=>[{id:"next",layout:"action",label:"next",palette:"violet",disabled:!this.store.loginNextEnabled(),progress:this.store.busy()&&!this.store.activeControl()?{state:"loading",shape:"button"}:null}]);installedActions=[{id:"install",icon:"install_desktop",layout:"pill",label:"install.app",palette:"green",disabled:!0}];model=U(()=>({errorMessage:this.store.error()||(this.store.locationSelected()?null:"entry.permissions.location.required"),title:"app.setup.title",size:"small",height:"auto",mobilePresentation:"fullscreen",headerTone:"accent",headerPalette:"violet",showClose:!0,closeOnBackdrop:!1,backdropTone:"dim",headerActions:[{id:"help",guideFieldId:"help",icon:"question_mark",palette:"blue",ariaLabel:this.i18n.translate("app.setup.help.title")}],onAction:()=>this.helpOpen.set(!0)}));helpModel={title:"app.setup.help.title",size:"default",height:"auto",headerTone:"accent",headerPalette:"blue",showClose:!0,backdropTone:"dim"};allHelpSections=[{id:"location",icon:"location_on",tone:"blue"},{id:"notifications",icon:"notifications",tone:"violet"},{id:"install",icon:"install_mobile",tone:"green"},{id:"blocked",icon:"block",tone:"rose"},{id:"android",icon:"android",tone:"teal"},{id:"ios",icon:"phone_iphone",tone:"orange"}];helpSections=U(()=>this.store.pwa.nativeContainer?this.allHelpSections.filter(t=>t.id!=="install"):this.allHelpSections);toggles=U(()=>{let t=[{id:"location",kind:"toggle",layout:"pill",icon:"location_on",label:"app.setup.location",palette:"blue",togglePalette:this.store.locationSelected()&&this.store.locationAvailable()?"green":this.store.locationPermission()==="denied"?"red":this.store.locationSelected()?"blue":"slate",checked:this.store.locationSelected(),showToggleIndicator:!0,progress:this.controlProgress("location"),disabled:this.store.actionPending()||this.store.locationPermissionPending()}];return t.push({id:"notifications",kind:"toggle",layout:"pill",icon:"notifications",label:"app.setup.notifications",palette:"violet",togglePalette:this.store.notificationsSelected()&&this.store.messaging.notificationPermission()==="granted"?"green":this.store.messaging.notificationPermission()==="denied"?"red":this.store.notificationsSelected()?"blue":"slate",checked:this.store.notificationsSelected(),showToggleIndicator:!0,progress:this.controlProgress("notifications"),disabled:this.store.actionPending()||this.store.notificationConfigurationPending()||!this.store.messaging.notificationsConfigured}),t});installActions=U(()=>[{id:"install",icon:"install_desktop",layout:"pill",label:"install.app",palette:"violet",disabled:!this.store.pwa.installAvailable()||this.store.actionPending()||this.store.pwa.installActionPending(),progress:{state:this.store.pwa.installBusy()?"loading":null}}]);controlProgress(t){let e=this.store.activeControl()===t;return e&&this.store.actionPending()?et({state:"loading",shape:"button"},this.store.busy()?{durationMs:de.locationRequestTimeoutMs}:{}):e&&this.store.error()?{state:"error",shape:"button"}:e&&this.store.saveSucceeded()?{state:"success",shape:"button",durationMs:1e3}:null}constructor(){Tt(()=>{this.store.isOpen()||this.helpOpen.set(!1)})}refreshPermissions(){this.store.isOpen()&&this.store.refreshPermissions()}toggle(t){this.store.actionPending()||(t.id==="location"?this.store.toggleLocation():t.id==="notifications"&&this.store.toggleNotifications())}action(t){t.id==="next"&&this.store.loginNextEnabled()?this.store.allow("next"):t.id==="install"?this.store.install():t.id==="open-browser"?this.store.pwa.openInBrowser():t.id==="privacy"&&this.store.openPrivacy()}static \u0275fac=function(t){return new(t||g)};static \u0275cmp=(function(){let t=r=>[r],e=(r,p)=>p.id;function l(r,p){if(r&1){let u=D();o(0,"section",2)(1,"h3",11),d(2),v(3,"i18n"),a(),o(4,"p"),d(5),v(6,"i18n"),a(),o(7,"app-menu",12),L("itemSelect",function(N){z(u);let q=c(2);return R(q.action(N))}),a()()}if(r&2){let u=c(2);n(2),b(x(3,4,"app.setup.open.browser")),n(3),b(x(6,6,"app.setup.open.browser.help")),n(2),P("model",u.actionModel)("items",u.browserActions)}}function m(r,p){if(r&1){let u=D();o(0,"div",13),v(1,"i18n"),v(2,"i18n"),o(3,"span",14)(4,"mat-icon",15),d(5),a()(),o(6,"app-menu",16),L("itemSelect",function(N){z(u);let q=c(2);return R(q.toggle(N))}),a()()}if(r&2){let u=p.$implicit,N=c(2),q=u.id==="location"?!N.store.locationSetupMissing():N.store.messaging.deviceNotificationsEnabled(),j=u.id==="notifications"&&!N.store.notificationConfigurationPending()&&!N.store.messaging.notificationsConfigured;T("is-complete",q)("is-blocked",!q&&j),E("data-step",u.id)("aria-label",x(1,9,"app.setup."+u.id)+": "+x(2,11,q?"done":j?"blocked":"pending")),n(5),b(q?"check":j?"block":"priority_high"),n(),P("items",ce(13,t,u)),E("data-guide-field",u.id)}}function y(r,p){if(r&1){let u=D();o(0,"section",7)(1,"h3",17),d(2),v(3,"i18n"),a(),o(4,"p"),d(5),v(6,"i18n"),a(),o(7,"div",18),v(8,"i18n"),v(9,"i18n"),o(10,"span",14)(11,"mat-icon",15),d(12),a()(),o(13,"app-menu",19),L("itemSelect",function(N){z(u);let q=c(2);return R(q.action(N))}),a()()()}if(r&2){let u=c(2);n(2),b(x(3,10,"install.app")),n(3),b(x(6,12,"app.setup.description"));let N=u.store.pwa.installed(),q=!u.store.pwa.installAvailable()&&!u.store.pwa.installActionPending(),j=N?u.installedActions:u.installActions();n(2),T("is-complete",N)("is-blocked",!N&&q),E("aria-label",x(8,14,"install.app")+": "+x(9,16,N?"done":q?"blocked":"pending")),n(5),b(N?"check":q?"block":"priority_high"),n(),P("model",u.actionModel)("items",j)}}function O(r,p){if(r&1){let u=D();o(0,"section",8),v(1,"i18n"),o(2,"div",20),v(3,"i18n"),v(4,"i18n"),o(5,"span",14)(6,"mat-icon",15),d(7),a()(),o(8,"app-menu",21),L("itemSelect",function(N){z(u);let q=c(2);return R(q.action(N))}),a()()()}if(r&2){let u=c(2);E("aria-label",x(1,7,"privacy"));let N=!u.store.privacyMissing();n(2),T("is-complete",N),E("aria-label",x(3,9,"privacy")+": "+x(4,11,N?"done":"pending")),n(5),b(N?"check":"priority_high"),n(),P("model",u.actionModel)("items",u.privacyActions())}}function C(r,p){if(r&1){let u=D();o(0,"app-menu",22),L("itemSelect",function(N){z(u);let q=c(2);return R(q.action(N))}),a()}if(r&2){let u=c(2);P("items",u.loginActions())}}function k(r,p){if(r&1&&(o(0,"section",25)(1,"h3")(2,"mat-icon",15),d(3),a(),d(4),v(5,"i18n"),a(),o(6,"p"),d(7),v(8,"i18n"),a()()),r&2){let u=p.$implicit;E("data-tone",u.tone),n(3),b(u.icon),n(),b(x(5,4,"app.setup.help."+u.id+".title")),n(3),b(x(8,6,"app.setup.help."+u.id+".text"))}}function h(r,p){if(r&1){let u=D();o(0,"app-popup",23),L("closeRequested",function(){z(u);let N=c(2);return R(N.helpOpen.set(!1))}),o(1,"div",24),Y(2,k,9,8,"section",25,e),a()()}if(r&2){let u=c(2);P("model",u.helpModel),n(2),W(u.helpSections())}}function I(r,p){if(r&1){let u=D();o(0,"app-popup",0),L("closeRequested",function(){z(u);let N=c();return R(N.store.close())}),o(1,"div",1),_(2,l,8,8,"section",2),o(3,"div",3)(4,"section",4)(5,"h3",5),d(6),v(7,"i18n"),a(),o(8,"p"),d(9),v(10,"i18n"),a(),Y(11,m,7,15,"div",6,e),a(),_(13,y,14,18,"section",7),_(14,O,9,13,"section",8),a(),_(15,C,1,1,"app-menu",9),a()(),_(16,h,4,1,"app-popup",10)}if(r&2){let u=c();P("model",u.model()),n(2),S(u.store.pwa.nativeContainer?-1:2),n(4),b(x(7,8,"app.setup.permissions")),n(3),b(x(10,10,"app.setup.permission.help")),n(2),W(u.toggles()),n(2),S(u.store.pwa.nativeContainer?-1:13),n(),S(u.store.privacyMissing()!==null?14:-1),n(),S(u.store.loginRequested()?15:-1),n(),S(u.helpOpen()?16:-1)}}return V({type:g,selectors:[["app-setup-popup"]],hostBindings:function(r,p){r&1&&L("focus",function(){return p.refreshPermissions()},yt)},decls:1,vars:1,consts:[["guideContext","landing.setup",3,"closeRequested","model"],["data-guide-surface","landing.setup",1,"app-setup-content"],["aria-labelledby","setup-browser",1,"app-setup-section","app-setup-browser"],[1,"app-setup-checklist"],["aria-labelledby","setup-permissions",1,"app-setup-section"],["id","setup-permissions"],["role","group",1,"app-setup-step",3,"is-complete","is-blocked"],["aria-labelledby","setup-install",1,"app-setup-section","app-setup-install"],[1,"app-setup-section","app-setup-privacy"],["kind","inline",1,"app-setup-next",3,"items"],[3,"model"],["id","setup-browser"],["kind","inline",1,"app-setup-action",3,"itemSelect","model","items"],["role","group",1,"app-setup-step"],[1,"app-setup-step-badge"],["aria-hidden","true"],["kind","inline",1,"app-setup-toggle",3,"itemSelect","items"],["id","setup-install"],["data-step","install","role","group",1,"app-setup-step"],["kind","inline","data-guide-field","install",1,"app-setup-toggle","app-setup-action",3,"itemSelect","model","items"],["data-step","privacy","role","group",1,"app-setup-step"],["kind","inline","data-guide-field","privacy",1,"app-setup-toggle","app-setup-action",3,"itemSelect","model","items"],["kind","inline",1,"app-setup-next",3,"itemSelect","items"],[3,"closeRequested","model"],[1,"app-setup-help"],[1,"app-setup-help-card"]],template:function(r,p){r&1&&_(0,I,17,12),r&2&&S(p.store.isOpen()?0:-1)},dependencies:[ot,Ht,rt,st,lt],styles:['[_nghost-%COMP%]{--%NS%app-popup-small-width: 340px}.app-setup-content[_ngcontent-%COMP%], .app-setup-section[_ngcontent-%COMP%]{display:grid;grid-template-columns:minmax(0, 1fr);min-width:0;gap:.65rem}.app-setup-content[_ngcontent-%COMP%]{padding:.5rem;color:#28415f;line-height:1.4}h3[_ngcontent-%COMP%], p[_ngcontent-%COMP%]{margin:0}h3[_ngcontent-%COMP%]{font-size:.95rem}p[_ngcontent-%COMP%]{font-size:.9rem;overflow-wrap:anywhere}.app-setup-install[_ngcontent-%COMP%]{border-top:1px solid #dce3ed;padding-top:.8rem;margin-top:.3rem}.app-setup-error[_ngcontent-%COMP%]{color:#a32035}app-menu[_ngcontent-%COMP%]{max-width:100%}.app-setup-action[_ngcontent-%COMP%]{justify-self:stretch}.app-setup-next[_ngcontent-%COMP%]{--%NS%app-menu-row-width: 100%;--%NS%app-menu-row-item-width: 100%;justify-self:stretch;border-top:1px solid #dce3ed;padding-top:.8rem}.app-setup-toggle[_ngcontent-%COMP%]{--%NS%app-menu-row-width: 100%;--%NS%app-menu-row-justify: flex-start;--%NS%app-menu-row-item-width: min(14rem, 100%);--%NS%app-menu-row-item-justify: space-between}.app-setup-help[_ngcontent-%COMP%]{display:grid;grid-template-columns:repeat(2, minmax(0, 1fr));gap:.65rem;padding:.25rem;color:#28415f;line-height:1.45}.app-setup-help-card[_ngcontent-%COMP%]{--%NS%help-accent: #315fcf;--%NS%help-soft: #eef5ff;min-width:0;padding:.8rem;border:1px solid color-mix(in srgb, var(--%NS%help-accent) 34%, transparent);border-radius:14px;background:linear-gradient(155deg, var(--%NS%help-soft), #fff 76%)}.app-setup-help-card[data-tone=violet][_ngcontent-%COMP%]{--%NS%help-accent: #7247db;--%NS%help-soft: #f4efff}.app-setup-help-card[data-tone=green][_ngcontent-%COMP%]{--%NS%help-accent: #176b47;--%NS%help-soft: #ecfaf2}.app-setup-help-card[data-tone=rose][_ngcontent-%COMP%]{--%NS%help-accent: #b85072;--%NS%help-soft: #fff0f4}.app-setup-help-card[data-tone=teal][_ngcontent-%COMP%]{--%NS%help-accent: #167887;--%NS%help-soft: #eaf9fb}.app-setup-help-card[data-tone=orange][_ngcontent-%COMP%]{--%NS%help-accent: #a94808;--%NS%help-soft: #fff3e8}.app-setup-help-card[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{display:flex;align-items:center;gap:.5rem;color:var(--%NS%help-accent);margin-bottom:.5rem}.app-setup-help-card[_ngcontent-%COMP%]   mat-icon[_ngcontent-%COMP%]{flex:0 0 auto}@media(max-width: 760px){.app-setup-help[_ngcontent-%COMP%]{grid-template-columns:minmax(0, 1fr)}}.app-setup-browser[_ngcontent-%COMP%]{padding:.8rem;border:2px solid #edbd6b;border-radius:12px;background:linear-gradient(135deg, #fff5cf, #fff0f6);color:#513a50}.app-setup-browser[_ngcontent-%COMP%]   h3[_ngcontent-%COMP%]{color:#713cb0}.app-setup-browser[_ngcontent-%COMP%]   p[_ngcontent-%COMP%]{font-weight:500}.app-setup-privacy[_ngcontent-%COMP%]{border-top:1px solid #dce3ed;padding-top:.8rem;margin-top:.3rem}.app-setup-checklist[_ngcontent-%COMP%]{display:grid;gap:.65rem;position:relative;padding-left:36px}.app-setup-checklist[_ngcontent-%COMP%]::before{content:"";position:absolute;left:11px;top:12px;bottom:19px;width:2px;background:#cbd5e1}.app-setup-step[_ngcontent-%COMP%]{position:relative;min-width:0}.app-setup-step-badge[_ngcontent-%COMP%]{position:absolute;left:-36px;top:50%;transform:translateY(-50%);display:grid;place-items:center;width:24px;height:24px;border:1px solid #bf701c;border-radius:50%;background:#fff4df;color:#8c4908}.app-setup-step-badge[_ngcontent-%COMP%]   mat-icon[_ngcontent-%COMP%]{display:block;font-size:18px;line-height:18px;width:18px;height:18px}.app-setup-step.is-complete[_ngcontent-%COMP%]   .app-setup-step-badge[_ngcontent-%COMP%]{background:#eaf8f0;border-color:#399467;color:#176b47}.app-setup-step.is-blocked[_ngcontent-%COMP%]   .app-setup-step-badge[_ngcontent-%COMP%]{background:#fff0f2;border-color:#c93240;color:#ad2030}'],changeDetection:1})})()}return g})(),tn=Object.freeze({__proto__:null,AppSetupPopupComponent:Xe}),en=/{{([^{}]+)}}/g;function nn(g,M,t){let e=on(M);return`${g??""}`.replace(en,(l,m)=>{switch(m.trim()){case"deployment.privacy.contactDetails":return e?an(e,t):`<p>${G(t.contactNotPublished)}</p>`;case"deployment.privacy.deletionEmailRoute":return e?rn(e,t):"";default:return""}})}function on(g){let M=`${g?.dataControllerName??""}`.trim(),t=`${g?.privacyContactEmail??""}`.trim().toLowerCase();return g?.configured!==!0||!M||!X.isEmail(t)?null:{configured:!0,dataControllerName:M,privacyContactEmail:t}}function an(g,M){let t=G(g.privacyContactEmail);return["<ul>","<li>",`<strong>${G(M.dataControllerLabel)}:</strong> `,G(g.dataControllerName),"</li>","<li>",`<strong>${G(M.privacyContactEmailLabel)}:</strong> `,`<a href="mailto:${t}">${t}</a>`,"</li>","</ul>"].join("")}function rn(g,M){let t=G(g.privacyContactEmail);return["<p>",G(M.deletionEmailPrefix)," ",`<a href="mailto:${t}">${t}</a>`,G(M.deletionEmailSuffix),"</p>"].join("")}var sn={"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"};function G(g){return`${g??""}`.replace(/[&<>"']/g,M=>sn[M])}var Jt=(()=>{class g{deploymentConfiguration=A(Ee);deploymentBranding=this.deploymentConfiguration.branding;i18n=A(kt);route=A(Te);helpCenter=A(Ue);config=Q(null);action=new Z;openSectionId=H("");selectedSectionIds=H(new Set);initialSelectedSectionIds=new Set;selectionInputSignature="";sectionSignature="";openSectionSignature="";routeConfig=H(null);actionLayout={actionSizing:"content"};ngOnInit(){this.config()||this.prepareRouteDocument()}ngOnChanges(){this.syncSelectionFromConfig(),this.syncOpenSection()}view=U(()=>{this.i18n.revision();let t=this.activeConfig();if(t?.open===!1)return null;let e=t?.shell==="popup",l=this.uiText(t?.title?.trim()||"document.title"),m=t?.description?.trim(),y=m?this.uiText(m):"",O=t?.versionLabel?.trim()??"",C=this.uiText(t?.ariaLabel?.trim()||t?.title||"document.title"),k=this.normalizeHeaderPalette(t?.headerPalette),h=t?.loading===!0,I=!!t?.sections?.length,r=!h&&!I;return{popup:e?{title:l,subtitle:y,headerBadge:O,ariaLabel:C,headerPalette:k,closeAriaLabel:this.uiText(t?.closeAriaLabel?.trim()||"Close document"),translateTitle:!1,translateSubtitle:!1,translateHeaderBadge:!1,closeOnBackdrop:t?.closeOnBackdrop!==!1,size:"wide",height:"full",headerLayout:"document",bodyLayout:"flush",backdropTone:"dim",onClose:p=>this.requestClose(p)}:null,title:l,description:y,versionLabel:O,ariaLabel:C,loading:h,hasSections:I,headerPaletteClass:`document-viewer-header-${k}`,showBrand:!e&&t?.showBrand!==!1,loadingLabel:h?this.uiText(t?.loadingLabel?.trim()||"Loading document"):"",emptyIcon:t?.emptyState?.icon?.trim()||"description",emptyTitle:r?this.uiText(t?.emptyState?.title?.trim()||"Document is not available"):"",emptyDescription:r?this.uiText(t?.emptyState?.description?.trim()||"Document content is not available right now."):"",statusMessage:t?.statusMessage?.trim()??"",statusToneClass:t?.statusTone==="error"?"document-viewer-status-message-error":"document-viewer-status-message-default"}});requestClose(t){t?.stopPropagation(),this.activeConfig()?.onClose?.()}toggleSectionSelection(t,e){if(e?.preventDefault(),e?.stopPropagation(),e?.stopImmediatePropagation(),!t.toggleable)return;let l=new Set(this.selectedSectionIds());l.has(t.id)?l.delete(t.id):l.add(t.id),this.selectedSectionIds.set(l)}documentAccordionModel=U(()=>({items:this.resolvedSections().map(t=>({id:t.id,title:t.title,icon:t.icon,palette:this.sectionAccordionPalette(t),open:this.openSectionId()===t.id,selectable:t.toggleable===!0,selected:this.isSectionSelected(t),selectionAriaLabel:this.selectionAriaLabel(t),context:t})),labelSize:"large"}));documentSectionFromItem(t){return t.context??this.resolvedSections().find(e=>e.id===t.id)??null}onDocumentAccordionToggle(t){this.openSectionId.set(t.open?t.id:"")}onDocumentAccordionSelectionToggle(t){let e=this.documentSectionFromItem(t.item);e&&this.toggleSectionSelection(e,t.sourceEvent)}isSectionSelected(t){return this.selectedSectionIds().has(t.id)}sectionAccordionPalette(t){return t.tone==="mandatory"?"amber":t.tone==="optional"?"blue":"slate"}selectionAriaLabel(t){let e=t.title?.trim()||this.uiText("Section");return this.isSectionSelected(t)?this.uiText(`${e} selected`):this.uiText(`Select ${e}`)}visibleActions=U(()=>(this.activeConfig()?.actions??[]).filter(t=>this.isActionVisible(t.visible)));actionMenuItems=U(()=>this.visibleActions().map(t=>({id:t.id,label:t.label,icon:t.icon??void 0,kind:"action",layout:"action",palette:t.palette??"blue",disabled:t.disabled===!0,progress:t.progress??null,ariaLabel:t.label})));onActionMenuSelect(t){let e=this.visibleActions().find(l=>l.id===t.id);!e||e.disabled||this.emitDocumentAction(e,t.sourceEvent)}uiText(t){return this.i18n.translateParams(t,{productName:this.deploymentBranding().productName})}syncSelectionFromConfig(){let t=this.activeConfig(),e=t?.sections??[],l=e.map(O=>`${O.id}:${O.toggleable===!0}:${O.selected===!0}`).join("|"),m=t?.selectedSectionIds?t.selectedSectionIds.map(O=>`${O??""}`.trim()).filter(Boolean):e.filter(O=>O.selected===!0).map(O=>O.id),y=m.join("|");l===this.sectionSignature&&y===this.selectionInputSignature||(this.sectionSignature=l,this.selectionInputSignature=y,this.selectedSectionIds.set(new Set(m)),this.initialSelectedSectionIds=new Set(m))}syncOpenSection(){let t=this.activeConfig()?.sections??[],e=t.map(m=>m.id).join("|");if(t.length===0){this.openSectionSignature="",this.openSectionId.set("");return}let l=e!==this.openSectionSignature;if(this.openSectionSignature=e,!l){this.openSectionId()&&!t.some(m=>m.id===this.openSectionId())&&this.openSectionId.set(t[0].id);return}(!this.openSectionId()||!t.some(m=>m.id===this.openSectionId()))&&this.openSectionId.set(t[0].id)}currentSelectedSectionIds(){return Array.from(this.selectedSectionIds()).sort(X.compareCodeUnits)}isSelectionDirty(){let t=this.currentSelectedSectionIds(),e=Array.from(this.initialSelectedSectionIds).sort(X.compareCodeUnits);return t.length!==e.length?!0:t.some((l,m)=>l!==e[m])}isActionVisible(t){return t==="dirty"?this.isSelectionDirty():t!==!1}emitDocumentAction(t,e){this.action.emit({id:t.id,action:t,selectedSectionIds:this.currentSelectedSectionIds(),sourceEvent:e??new Event(t.id)})}normalizeHeaderPalette(t){return X.enumValue(t,De,"amber")}activeConfig=U(()=>this.config()??this.routeConfig());async prepareRouteDocument(){let t=this.route.snapshot.data,e=this.normalizeDocumentKind(t.documentKind);this.routeConfig.set(this.createRouteConfig(t,null,!0));try{await this.helpCenter.preload(e),this.routeConfig.set(this.createRouteConfig(t,this.activeRevision(e),!1)),this.syncSelectionFromConfig(),this.syncOpenSection()}catch{this.routeConfig.set(this.createRouteConfig(t,null,!1))}}createRouteConfig(t,e,l){let m=this.normalizeDocumentKind(t.documentKind);return{shell:"page",open:!0,ariaLabel:t.ariaLabel?.trim()||this.defaultAriaLabel(m),title:e?.summary?.trim()||t.title?.trim()||this.defaultTitle(m),description:e?.description?.trim()||t.description?.trim()||this.defaultDescription(m),versionLabel:this.routeVersionLabel(e?.version),headerPalette:this.routeHeaderPalette(m,e?.headerColor??t.headerPalette),loading:l,loadingLabel:t.loadingLabel?.trim()||this.defaultLoadingLabel(m),emptyState:{icon:t.emptyIcon?.trim()||this.defaultEmptyIcon(m),title:t.emptyTitle?.trim()||this.defaultEmptyTitle(m),description:t.emptyDescription?.trim()||this.defaultEmptyDescription(m)},sections:(e?.sections??[]).map(y=>({id:y.id,icon:y.icon,title:y.title,blurb:y.blurb,contentHtml:y.contentHtml,points:y.points,details:y.details}))}}resolvedSections=U(()=>{this.i18n.revision();let t=this.deploymentConfiguration.privacyContact(),e={dataControllerLabel:this.i18n.translate("deployment.privacy.data.controller"),privacyContactEmailLabel:this.i18n.translate("deployment.privacy.contact.email"),contactNotPublished:this.i18n.translate("deployment.privacy.contact.not.published"),deletionEmailPrefix:this.i18n.translate("deployment.privacy.deletion.email.prefix"),deletionEmailSuffix:this.i18n.translate("deployment.privacy.deletion.email.suffix")};return(this.activeConfig()?.sections??[]).map(l=>Et(et({},l),{blurb:je(l),contentHtml:nn(l.contentHtml,t,e)}))});activeRevision(t){return t==="privacy"?this.helpCenter.activePrivacyRevision():t==="terms"?this.helpCenter.activeTermsRevision():this.helpCenter.activeRevision()}normalizeDocumentKind(t){return t==="privacy"||t==="terms"?t:"help"}routeVersionLabel(t){return Number.isFinite(Number(t))&&Number(t)>0?`v${Math.trunc(Number(t))}`:""}routeHeaderPalette(t,e){let l=this.normalizeHeaderPalette(e);return t==="help"&&l==="amber"?"teal":l}defaultAriaLabel(t){return t==="privacy"?"privacy.consent.aria":t==="terms"?"terms.document.aria":"help"}defaultTitle(t){return t==="privacy"?"privacy.document.title":t==="terms"?"terms.document.title":"help"}defaultDescription(t){return t==="terms"?"document.terms.description":""}defaultLoadingLabel(t){return t==="privacy"?"privacy.document.loading":t==="terms"?"terms.document.loading":"help.document.loading"}defaultEmptyIcon(t){return t==="privacy"?"policy":t==="terms"?"rule":"help_outline"}defaultEmptyTitle(t){return t==="privacy"?"privacy.document.unavailable.title":t==="terms"?"terms.document.unavailable.title":"help.document.unavailable.title"}defaultEmptyDescription(t){return t==="privacy"?"privacy.document.unavailable.description":t==="terms"?"terms.document.unavailable.description":"help.document.unavailable.description"}static \u0275fac=function(t){return new(t||g)};static \u0275cmp=(function(){function t(i,f){if(i&1&&(o(0,"article",5),B(1,"app-indicator",8),o(2,"span"),d(3),a()()),i&2){let s=c(2);n(3),b(s.loadingLabel)}}function e(i,f){if(i&1&&(o(0,"p",11),d(1),a()),i&2){let s=c();n(),b(s.blurb)}}function l(i,f){if(i&1&&B(0,"div",12),i&2){let s=c();P("appLazyHtmlImages",!0)("innerHTML",s.contentHtml,At)}}function m(i,f){if(i&1&&(o(0,"li",14),d(1),a()),i&2){let s=f.$implicit;n(),b(s)}}function y(i,f){if(i&1&&(o(0,"ul",13),Y(1,m,2,1,"li",14,St),a()),i&2){let s=c();n(),W(s.points)}}function O(i,f){if(i&1&&(o(0,"li",14),d(1),a()),i&2){let s=f.$implicit;n(),b(s)}}function C(i,f){if(i&1&&(o(0,"ul",13),Y(1,O,2,1,"li",14,St),a()),i&2){let s=c();n(),W(s.details)}}function k(i,f){if(i&1&&(o(0,"div",10),_(1,e,2,1,"p",11),_(2,l,1,2,"div",12),_(3,y,3,0,"ul",13),_(4,C,3,0,"ul",13),a()),i&2){let s=f;n(),S(s.blurb?1:-1),n(),S(s.contentHtml?2:-1),n(),S(s.points?.length?3:-1),n(),S(s.details?.length?4:-1)}}function h(i,f){if(i&1&&_(0,k,5,4,"div",10),i&2){let s,w=f.$implicit;S((s=w.context)?0:-1,s)}}function I(i,f){if(i&1){let s=D();o(0,"app-accordion",9),L("itemToggle",function(w){z(s);let $=c(3);return R($.onDocumentAccordionToggle(w))})("itemSelectionToggle",function(w){z(s);let $=c(3);return R($.onDocumentAccordionSelectionToggle(w))}),a(),ht(1,h,1,1,"ng-template",null,1,xt)}if(i&2){let s=K(2),w=c(3);P("model",w.documentAccordionModel())("itemTemplate",s)}}function r(i,f){if(i&1&&(o(0,"article",6)(1,"mat-icon"),d(2),a(),o(3,"h4"),d(4),a(),o(5,"p"),d(6),a()()),i&2){let s=c(2);n(2),b(s.emptyIcon),n(2),b(s.emptyTitle),n(2),b(s.emptyDescription)}}function p(i,f){if(i&1&&(o(0,"span",16),d(1),a()),i&2){let s=c(3);P("ngClass",s.statusToneClass),n(),b(s.statusMessage)}}function u(i,f){if(i&1){let s=D();o(0,"app-menu",18),L("itemSelect",function(w){z(s);let $=c(4);return R($.onActionMenuSelect(w))}),a()}if(i&2){c(2);let s=nt(4),w=c(2);P("model",w.actionLayout)("items",s)}}function N(i,f){if(i&1&&(o(0,"footer",15),_(1,p,2,2,"span",16),_(2,u,1,2,"app-menu",17),a()),i&2){c();let s=nt(4),w=c();T("document-viewer-actions-single",s.length<=1),n(),S(w.statusMessage?1:-1),n(),S(s.length>0?2:-1)}}function q(i,f){if(i&1&&(o(0,"div",4),_(1,t,4,1,"article",5)(2,I,3,2)(3,r,7,3,"article",6),a(),ft(4),_(5,N,3,4,"footer",7)),i&2){let s=c();T("document-viewer-content-loading",s.loading),n(),S(s.loading?1:s.hasSections?2:3),n(3);let w=vt(c().actionMenuItems());n(),S(s.statusMessage||w.length>0?5:-1)}}function j(i,f){if(i&1&&(o(0,"app-popup",2),at(1,19),a()),i&2){c();let s=K(1);P("model",f)("zIndex",2400),n(),P("ngTemplateOutlet",s)}}function dt(i,f){i&1&&(o(0,"a",22),B(1,"app-deployment-brand"),a())}function ct(i,f){if(i&1&&(o(0,"p",14),d(1),a()),i&2){let s=c(2);n(),b(s.description)}}function mt(i,f){if(i&1&&(o(0,"span",25),d(1),a()),i&2){let s=c(2);n(),b(s.versionLabel)}}function ut(i,f){if(i&1&&(o(0,"section",3)(1,"article",20)(2,"header",21),_(3,dt,2,0,"a",22),o(4,"div",23)(5,"div",24)(6,"h2")(7,"span",14),d(8),a()(),_(9,ct,2,1,"p",14),a(),_(10,mt,2,1,"span",25),a()(),at(11,19),a()()),i&2){let s=c(),w=K(1);E("aria-label",s.ariaLabel),n(2),P("ngClass",s.headerPaletteClass),n(),S(s.showBrand?3:-1),n(5),b(s.title),n(),S(s.description?9:-1),n(),S(s.versionLabel?10:-1),n(),P("ngTemplateOutlet",w)}}function pt(i,f){if(i&1&&(ht(0,q,6,5,"ng-template",null,0,xt),_(2,j,2,3,"app-popup",2)(3,ut,12,7,"section",3)),i&2){let s;n(2),S((s=f.popup)?2:3,s)}}return V({type:g,selectors:[["app-document-viewer"]],inputs:{config:[1,"config"]},outputs:{action:"action"},features:[me],decls:1,vars:1,consts:[["documentViewerBody",""],["documentSectionTemplate",""],[3,"model","zIndex"],[1,"document-viewer-page"],[1,"document-viewer-content"],[1,"document-viewer-status","document-viewer-status-loading"],[1,"document-viewer-status"],[1,"document-viewer-actions",3,"document-viewer-actions-single"],["kind","load-ring","state","loading"],[1,"document-viewer-accordion",3,"itemToggle","itemSelectionToggle","model","itemTemplate"],[1,"document-viewer-section-body"],["data-i18n-ignore","",1,"document-viewer-lead"],["appLazyBgImage","","data-i18n-ignore","",1,"document-viewer-html",3,"appLazyHtmlImages","innerHTML"],[1,"document-viewer-list"],["data-i18n-ignore",""],[1,"document-viewer-actions"],["role","status",1,"document-viewer-status-message",3,"ngClass"],["kind","inline","layout","row",1,"document-viewer-action-menu",3,"model","items"],["kind","inline","layout","row",1,"document-viewer-action-menu",3,"itemSelect","model","items"],[3,"ngTemplateOutlet"],[1,"document-viewer-page-panel"],[1,"document-viewer-head",3,"ngClass"],["href","/",1,"document-viewer-brand"],[1,"document-viewer-head-row"],[1,"document-viewer-title-wrap"],[1,"document-viewer-version"]],template:function(i,f){if(i&1&&_(0,pt,4,1),i&2){let s;S((s=f.view())?0:-1,s)}},dependencies:[Ut,Dt,$t,rt,st,jt,$e,Be,Nt,Ht,ot],styles:["[_nghost-%COMP%]{display:contents}.document-viewer-page[_ngcontent-%COMP%]{box-sizing:border-box;min-height:0;height:100vh;overflow:hidden;display:grid;place-items:stretch;background:radial-gradient(circle at top left, rgba(80, 96, 125, 0.12), transparent 34rem),linear-gradient(180deg, #f8fbff 0%, #ffffff 46%, #f7f8fc 100%);color:#172033;padding:36px 16px 64px}.document-viewer-page-panel[_ngcontent-%COMP%]{position:relative;z-index:1;overflow:hidden;display:grid;grid-template-rows:auto minmax(0, 1fr) auto;border:1px solid rgba(198,210,226,.92);background:#fff;color:#172033}.document-viewer-page-panel[_ngcontent-%COMP%]{width:min(920px,100%);height:100%;min-height:0;margin:0 auto;border:1px solid rgba(35,45,72,.1);border-radius:14px;box-shadow:0 18px 58px rgba(45,57,86,.14)}.document-viewer-head[_ngcontent-%COMP%]{--%NS%document-viewer-header-bg: linear-gradient(180deg, #eef3f8 0%, #f8fafc 100%);--%NS%document-viewer-header-border: rgba(72, 92, 118, 0.24);--%NS%document-viewer-header-title: #304157;--%NS%document-viewer-header-text: rgba(48, 65, 87, 0.78);--%NS%document-viewer-header-pill-bg: #40566f;border-bottom:1px solid var(--%NS%document-viewer-header-border);background:var(--%NS%document-viewer-header-bg)}.document-viewer-header-amber[_ngcontent-%COMP%]{--%NS%document-viewer-header-bg: linear-gradient(180deg, #fbf4e8 0%, #fffaf0 100%);--%NS%document-viewer-header-border: rgba(157, 118, 41, 0.24);--%NS%document-viewer-header-title: #7c5618;--%NS%document-viewer-header-text: rgba(108, 74, 19, 0.84);--%NS%document-viewer-header-pill-bg: #b66a15}.document-viewer-header-blue[_ngcontent-%COMP%]{--%NS%document-viewer-header-bg: linear-gradient(180deg, #eef6ff 0%, #f8fbff 100%);--%NS%document-viewer-header-border: rgba(53, 96, 162, 0.24);--%NS%document-viewer-header-title: #1f3f6f;--%NS%document-viewer-header-text: rgba(46, 78, 119, 0.84);--%NS%document-viewer-header-pill-bg: #2f6fae}.document-viewer-header-green[_ngcontent-%COMP%]{--%NS%document-viewer-header-bg: linear-gradient(180deg, #f0fbf3 0%, #e4f7ea 100%);--%NS%document-viewer-header-border: rgba(58, 143, 91, 0.3);--%NS%document-viewer-header-title: #246b42;--%NS%document-viewer-header-text: rgba(35, 94, 58, 0.84);--%NS%document-viewer-header-pill-bg: #1f7a49}.document-viewer-header-teal[_ngcontent-%COMP%]{--%NS%document-viewer-header-bg: linear-gradient(180deg, #eefafa 0%, #f7fdfd 100%);--%NS%document-viewer-header-border: rgba(33, 126, 132, 0.24);--%NS%document-viewer-header-title: #17646d;--%NS%document-viewer-header-text: rgba(28, 91, 99, 0.84);--%NS%document-viewer-header-pill-bg: #197987}.document-viewer-header-rose[_ngcontent-%COMP%]{--%NS%document-viewer-header-bg: linear-gradient(180deg, #fff1f4 0%, #fff8fa 100%);--%NS%document-viewer-header-border: rgba(178, 69, 98, 0.26);--%NS%document-viewer-header-title: #8c2e49;--%NS%document-viewer-header-text: rgba(122, 45, 70, 0.84);--%NS%document-viewer-header-pill-bg: #b94462}.document-viewer-header-violet[_ngcontent-%COMP%]{--%NS%document-viewer-header-bg: linear-gradient(180deg, #f5f0ff 0%, #fbf8ff 100%);--%NS%document-viewer-header-border: rgba(107, 80, 175, 0.26);--%NS%document-viewer-header-title: #50398e;--%NS%document-viewer-header-text: rgba(75, 52, 128, 0.84);--%NS%document-viewer-header-pill-bg: #6b50af}.document-viewer-header-slate[_ngcontent-%COMP%]{--%NS%document-viewer-header-bg: linear-gradient(180deg, #eef3f8 0%, #f8fafc 100%);--%NS%document-viewer-header-border: rgba(72, 92, 118, 0.24);--%NS%document-viewer-header-title: #304157;--%NS%document-viewer-header-text: rgba(48, 65, 87, 0.78);--%NS%document-viewer-header-pill-bg: #40566f}.document-viewer-brand[_ngcontent-%COMP%]{display:inline-flex;align-items:center;gap:10px;width:fit-content;margin:18px 20px 0;color:inherit;text-decoration:none;font-weight:800;font-size:1.2rem;--%NS%deployment-brand-logo-size: 40px;--%NS%deployment-brand-gap: 10px}.document-viewer-brand[_ngcontent-%COMP%]   app-deployment-brand[_ngcontent-%COMP%]{filter:drop-shadow(0 8px 11px rgba(71, 68, 158, 0.18))}.document-viewer-head-row[_ngcontent-%COMP%]{display:grid;grid-template-columns:minmax(0, 1fr) auto;gap:16px;align-items:start;padding:18px 20px}.document-viewer-title-wrap[_ngcontent-%COMP%]{min-width:0}.document-viewer-title-wrap[_ngcontent-%COMP%]   h2[_ngcontent-%COMP%], .document-viewer-title-wrap[_ngcontent-%COMP%]   p[_ngcontent-%COMP%]{margin:0}.document-viewer-title-wrap[_ngcontent-%COMP%]   h2[_ngcontent-%COMP%]{color:var(--%NS%document-viewer-header-title);font-size:1.45rem;line-height:1.12}.document-viewer-title-wrap[_ngcontent-%COMP%]   p[_ngcontent-%COMP%]{margin-top:6px;color:var(--%NS%document-viewer-header-text);line-height:1.45;font-weight:400}.document-viewer-version[_ngcontent-%COMP%]{align-self:start;border-radius:999px;background:var(--%NS%document-viewer-header-pill-bg);color:#fff;padding:5px 10px;font-size:.78rem;font-weight:800}.document-viewer-content[_ngcontent-%COMP%]{flex:1 1 auto;overflow:auto;min-height:0;padding:18px;background:#f8fbff}.document-viewer-content-loading[_ngcontent-%COMP%]{display:grid;place-items:center}.document-viewer-accordion[_ngcontent-%COMP%]{display:block}.document-viewer-section-body[_ngcontent-%COMP%]{padding:.1rem .25rem .2rem;color:#33405a;line-height:1.62}.document-viewer-lead[_ngcontent-%COMP%]{margin:0 0 12px;color:#4b5872;line-height:1.58}.document-viewer-html[_ngcontent-%COMP%]   :is(p[_ngcontent-%COMP%], ul[_ngcontent-%COMP%], ol[_ngcontent-%COMP%]){margin:0 0 12px;color:#26374f;line-height:1.55}.document-viewer-html[_ngcontent-%COMP%]   :is(h3[_ngcontent-%COMP%], h4[_ngcontent-%COMP%]){margin:18px 0 10px;color:#172033}.document-viewer-html[_ngcontent-%COMP%]   ul[_ngcontent-%COMP%], .document-viewer-html[_ngcontent-%COMP%]   ol[_ngcontent-%COMP%], .document-viewer-list[_ngcontent-%COMP%]{display:grid;gap:8px;margin:0 0 12px;padding-left:1.2rem;color:#26374f}.document-viewer-html[_ngcontent-%COMP%]   :is(figure[_ngcontent-%COMP%]){margin:.85rem 0}.document-viewer-html[_ngcontent-%COMP%]   :is(img[_ngcontent-%COMP%]){max-width:100%;height:auto;border-radius:8px}.document-viewer-status[_ngcontent-%COMP%]{display:grid;place-items:center;min-height:220px;border:1px dashed rgba(83,105,139,.24);border-radius:8px;background:rgba(247,250,254,.82);color:rgba(44,63,92,.72);text-align:center;padding:2rem}.document-viewer-status[_ngcontent-%COMP%]   h4[_ngcontent-%COMP%], .document-viewer-status[_ngcontent-%COMP%]   p[_ngcontent-%COMP%]{margin:0}.document-viewer-status[_ngcontent-%COMP%]   .mat-icon[_ngcontent-%COMP%]{margin-bottom:.45rem;color:#6d86a8}.document-viewer-status-loading[_ngcontent-%COMP%]{gap:.7rem;min-height:180px;box-sizing:border-box;width:min(100%,360px);font-weight:800}.document-viewer-actions[_ngcontent-%COMP%]{display:flex;align-items:center;justify-content:flex-end;gap:12px;border-top:1px solid rgba(35,45,72,.1);background:#fff;padding:14px 18px}.document-viewer-actions-single[_ngcontent-%COMP%]{justify-content:flex-end}.document-viewer-status-message[_ngcontent-%COMP%]{margin-right:auto;font-size:.9rem;font-weight:700}.document-viewer-status-message-default[_ngcontent-%COMP%]{color:rgba(36,65,104,.72)}.document-viewer-status-message-error[_ngcontent-%COMP%]{color:#9b2c37}.document-viewer-action-menu[_ngcontent-%COMP%]{display:inline-flex}@media(max-width: 760px){.document-viewer-page[_ngcontent-%COMP%]{padding:0}.document-viewer-page-panel[_ngcontent-%COMP%]{width:100vw;height:100vh;max-height:none;min-height:0;border-radius:0;border-inline:0}.document-viewer-head-row[_ngcontent-%COMP%]{grid-template-columns:minmax(0, 1fr) max-content;gap:10px}.document-viewer-version[_ngcontent-%COMP%]{justify-self:start}.document-viewer-content[_ngcontent-%COMP%]{padding:.8rem}.document-viewer-actions[_ngcontent-%COMP%]{align-items:stretch;flex-direction:column}.document-viewer-status-message[_ngcontent-%COMP%]{margin-right:0}.document-viewer-action-menu[_ngcontent-%COMP%]{align-self:flex-end}}"],changeDetection:1})})()}return g})(),ln=Object.freeze({__proto__:null,DocumentViewerComponent:Jt}),dn=["providerFrame"];function cn(g,M){if(g&1&&(o(0,"app-popup",1),B(1,"iframe",2,0),v(3,"i18n"),a()),g&2){let t=c();P("model",t.popupModel())("zIndex",25200),n(),P("src",M,he),E("title",x(3,4,"payment.authorization.waiting.title"))}}var mn=class Rt{providerFrame;authorization=A(Fe);sanitizer=A(ue);sourceUrl=U(()=>{let M=this.authorization.waitingSurface()?.url;return M?this.sanitizer.bypassSecurityTrustResourceUrl(M):null});popupModel=U(()=>({title:"payment.authorization.waiting.title",subtitle:"payment.authorization.waiting.subtitle",ariaLabel:"payment.authorization.waiting.title",closeAriaLabel:"close",size:"wide",height:"full",headerTone:"accent",bodyLayout:"flush",closeOnBackdrop:!1,onClose:()=>this.authorization.closeWaitingSurface()}));onProviderMessage(M){let t=this.authorization.waitingSurface();if(!t||M.source!==this.providerFrame?.nativeElement.contentWindow)return;let e="";try{e=new URL(t.url,window.location.href).origin}catch{return}let l=M.data;M.origin!==e||l?.source!=="myscoutee-payment-simulator"||l.type!=="payment-authorization"||this.authorization.receiveProviderStatus(`${l.id??""}`,`${l.status??""}`)}static \u0275fac=function(M){return new(M||Rt)};static \u0275cmp=V({type:Rt,selectors:[["app-payment-authorization-popup"]],viewQuery:function(M,t){if(M&1&&pe(dn,5),M&2){let e;be(e=ge())&&(t.providerFrame=e.first)}},hostBindings:function(M,t){M&1&&L("message",function(e){return t.onProviderMessage(e)},yt)},decls:1,vars:1,consts:[["providerFrame",""],["guideContext","admin.payment-authorizations",1,"payment-authorization-popup",3,"model","zIndex"],["sandbox","allow-scripts allow-same-origin allow-forms",1,"payment-authorization-popup__frame",3,"src"]],template:function(M,t){if(M&1&&_(0,cn,4,6,"app-popup",1),M&2){let e;S((e=t.authorization.waitingSurface()&&t.sourceUrl())?0:-1,e)}},dependencies:[ot,lt],styles:["[_nghost-%COMP%]{display:contents}.payment-authorization-popup__frame[_ngcontent-%COMP%]{display:block;width:100%;height:100%;min-height:26rem;border:0;background:#eef3f9}"],changeDetection:1})},un=Object.freeze({__proto__:null,PaymentAuthorizationPopupComponent:mn});export{He as G,ln as a,Qe as b,tn as c,un as d,We as e,Ke as f,Zt as m,Jt as o,Kt as s};
