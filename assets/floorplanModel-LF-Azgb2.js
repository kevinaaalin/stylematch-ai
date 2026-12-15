import{C as zr}from"./floorplanReportDraft-CV8-anHR.js";import{c as Wr,S as hr,N as At,C as Xe,F as mr,M as kt,V as ke,R as Xr,a as ft,W as zt,b as tt,L as Jt,H as Tn,U as It,D as mt,B as gt,d as tn,t as Yr,e as qr,f as on,p as Kr,w as Ft,g as $r,E as Zr,h as nt,P as en,A as Qr,i as xt,j as vn,k as Qn,l as nn,m as rn,n as _r,o as Jr,q as Bt,r as En,s as jr,u as ea,v as qt,O as ta,x as na,y as ia,z as ra,G as aa,I as oa,J as sa,K as ca,Q as la,T as fa,X as da,Y as ua,Z as pa,_ as ha,$ as ma,a0 as _a,a1 as ga,a2 as va,a3 as bn,a4 as Gt,a5 as ln,a6 as Ea,a7 as Vt,a8 as Sa,a9 as Ma,aa as Ta,ab as xa,ac as gr,ad as Aa,ae as Ra,af as Ca,ag as ba,ah as Be,ai as Pa,aj as La,ak as Ua,al as yt,am as vr,an as mn,ao as _t,ap as Er,aq as wt,ar as Tt,as as Sn,at as Sr,au as Mr,av as fn,aw as Tr,ax as xr,ay as Da,az as wa,aA as Ia,aB as Ar,aC as Dt,aD as ya,aE as Na,aF as Oa,aG as Fa,aH as Ba,aI as Rr,aJ as Ga,aK as Cr,aL as br,aM as Pn,aN as Ln,aO as Un,aP as Dn,aQ as qe,aR as oi,aS as si,aT as ci,aU as li,aV as fi,aW as di,aX as ui,aY as pi,aZ as hi,a_ as mi,a$ as _i,b0 as gi,b1 as vi,b2 as Ei,b3 as Si,b4 as Mi,b5 as Ti,b6 as xi,b7 as Ai,b8 as Ri,b9 as Ci,ba as wn,bb as bi,bc as Pi,bd as Ha,be as Li,bf as Ui,bg as Di,bh as Hn,bi as Vn,bj as kn,bk as zn,bl as Wn,bm as Xn,bn as Yn,bo as Va,bp as wi,bq as ka,br as _n,bs as za,bt as Ii,bu as yi,bv as Ni,bw as qn,bx as Kn,by as Wa,bz as Pr,bA as Xa,bB as lt,bC as xn,bD as Ya,bE as qa,bF as Lr,bG as Mn,bH as Oi,bI as Ur,bJ as Fi,bK as Dr,bL as an,bM as Wt,bN as wr,bO as $n,bP as Ka,bQ as $a,bR as Za,bS as Bi,bT as Qa,bU as Ja,bV as ja,bW as eo,bX as to,bY as no,bZ as io,b_ as ro,b$ as ao,c0 as oo,c1 as so,c2 as co,c3 as lo,c4 as fo,c5 as uo,c6 as po,c7 as ho,c8 as mo,c9 as _o,ca as go,cb as vo,cc as dn,cd as Kt,ce as Eo,cf as So,cg as Mo,ch as Gi,ci as Hi,cj as To,ck as Vi}from"./FloorPlanVisualizer-CC0Iaxdr.js";import"./index-DT9oxqTC.js";import"./index-Cbf6q1LK.js";import"./index-CBGhNAls.js";import"./Combination-CUGzgjOS.js";import"./tabs-KlEfsz8E.js";import"./alert-BlOnhnVd.js";import"./input-Cf-0gTv6.js";import"./localAdapters-BwRylScO.js";import"./aiImageTasks-loo6gZM1.js";import"./aiTaskImage-DxeIYjg9.js";import"./AccountPointBalance-DkMnVhiv.js";import"./plus-CyqQcVfE.js";import"./textarea-yENebHVA.js";import"./eraser-DWD2y-SX.js";import"./minus-ChNg0TFf.js";import"./rotate-ccw-CfRio_RD.js";import"./WorkflowProjectPicker-Bq39EQSA.js";import"./upload-KQ1BK6iR.js";import"./camera-tHq6hwCS.js";import"./download-DJPhEBrP.js";import"./save-C4mSBjLo.js";/**
 * @license
 * Copyright 2010-2024 Three.js Authors
 * SPDX-License-Identifier: MIT
 */function Ir(){let e=null,n=!1,t=null,i=null;function s(a,h){t(a,h),i=e.requestAnimationFrame(s)}return{start:function(){n!==!0&&t!==null&&(i=e.requestAnimationFrame(s),n=!0)},stop:function(){e.cancelAnimationFrame(i),n=!1},setAnimationLoop:function(a){t=a},setContext:function(a){e=a}}}function xo(e){const n=new WeakMap;function t(f,P){const v=f.array,D=f.usage,T=v.byteLength,m=e.createBuffer();e.bindBuffer(P,m),e.bufferData(P,v,D),f.onUploadCallback();let _;if(v instanceof Float32Array)_=e.FLOAT;else if(v instanceof Uint16Array)f.isFloat16BufferAttribute?_=e.HALF_FLOAT:_=e.UNSIGNED_SHORT;else if(v instanceof Int16Array)_=e.SHORT;else if(v instanceof Uint32Array)_=e.UNSIGNED_INT;else if(v instanceof Int32Array)_=e.INT;else if(v instanceof Int8Array)_=e.BYTE;else if(v instanceof Uint8Array)_=e.UNSIGNED_BYTE;else if(v instanceof Uint8ClampedArray)_=e.UNSIGNED_BYTE;else throw new Error("THREE.WebGLAttributes: Unsupported buffer data format: "+v);return{buffer:m,type:_,bytesPerElement:v.BYTES_PER_ELEMENT,version:f.version,size:T}}function i(f,P,v){const D=P.array,T=P.updateRanges;if(e.bindBuffer(v,f),T.length===0)e.bufferSubData(v,0,D);else{T.sort((_,U)=>_.start-U.start);let m=0;for(let _=1;_<T.length;_++){const U=T[m],b=T[_];b.start<=U.start+U.count+1?U.count=Math.max(U.count,b.start+b.count-U.start):(++m,T[m]=b)}T.length=m+1;for(let _=0,U=T.length;_<U;_++){const b=T[_];e.bufferSubData(v,b.start*D.BYTES_PER_ELEMENT,D,b.start,b.count)}P.clearUpdateRanges()}P.onUploadCallback()}function s(f){return f.isInterleavedBufferAttribute&&(f=f.data),n.get(f)}function a(f){f.isInterleavedBufferAttribute&&(f=f.data);const P=n.get(f);P&&(e.deleteBuffer(P.buffer),n.delete(f))}function h(f,P){if(f.isInterleavedBufferAttribute&&(f=f.data),f.isGLBufferAttribute){const D=n.get(f);(!D||D.version<f.version)&&n.set(f,{buffer:f.buffer,type:f.type,bytesPerElement:f.elementSize,version:f.version});return}const v=n.get(f);if(v===void 0)n.set(f,t(f,P));else if(v.version<f.version){if(v.size!==f.array.byteLength)throw new Error("THREE.WebGLAttributes: The size of the buffer attribute's array buffer does not match the original size. Resizing buffer attributes is not supported.");i(v.buffer,f,P),v.version=f.version}}return{get:s,remove:a,update:h}}var Ao=`#ifdef USE_ALPHAHASH
	if ( diffuseColor.a < getAlphaHashThreshold( vPosition ) ) discard;
#endif`,Ro=`#ifdef USE_ALPHAHASH
	const float ALPHA_HASH_SCALE = 0.05;
	float hash2D( vec2 value ) {
		return fract( 1.0e4 * sin( 17.0 * value.x + 0.1 * value.y ) * ( 0.1 + abs( sin( 13.0 * value.y + value.x ) ) ) );
	}
	float hash3D( vec3 value ) {
		return hash2D( vec2( hash2D( value.xy ), value.z ) );
	}
	float getAlphaHashThreshold( vec3 position ) {
		float maxDeriv = max(
			length( dFdx( position.xyz ) ),
			length( dFdy( position.xyz ) )
		);
		float pixScale = 1.0 / ( ALPHA_HASH_SCALE * maxDeriv );
		vec2 pixScales = vec2(
			exp2( floor( log2( pixScale ) ) ),
			exp2( ceil( log2( pixScale ) ) )
		);
		vec2 alpha = vec2(
			hash3D( floor( pixScales.x * position.xyz ) ),
			hash3D( floor( pixScales.y * position.xyz ) )
		);
		float lerpFactor = fract( log2( pixScale ) );
		float x = ( 1.0 - lerpFactor ) * alpha.x + lerpFactor * alpha.y;
		float a = min( lerpFactor, 1.0 - lerpFactor );
		vec3 cases = vec3(
			x * x / ( 2.0 * a * ( 1.0 - a ) ),
			( x - 0.5 * a ) / ( 1.0 - a ),
			1.0 - ( ( 1.0 - x ) * ( 1.0 - x ) / ( 2.0 * a * ( 1.0 - a ) ) )
		);
		float threshold = ( x < ( 1.0 - a ) )
			? ( ( x < a ) ? cases.x : cases.y )
			: cases.z;
		return clamp( threshold , 1.0e-6, 1.0 );
	}
#endif`,Co=`#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, vAlphaMapUv ).g;
#endif`,bo=`#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,Po=`#ifdef USE_ALPHATEST
	#ifdef ALPHA_TO_COVERAGE
	diffuseColor.a = smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a );
	if ( diffuseColor.a == 0.0 ) discard;
	#else
	if ( diffuseColor.a < alphaTest ) discard;
	#endif
#endif`,Lo=`#ifdef USE_ALPHATEST
	uniform float alphaTest;
#endif`,Uo=`#ifdef USE_AOMAP
	float ambientOcclusion = ( texture2D( aoMap, vAoMapUv ).r - 1.0 ) * aoMapIntensity + 1.0;
	reflectedLight.indirectDiffuse *= ambientOcclusion;
	#if defined( USE_CLEARCOAT ) 
		clearcoatSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_SHEEN ) 
		sheenSpecularIndirect *= ambientOcclusion;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD )
		float dotNV = saturate( dot( geometryNormal, geometryViewDir ) );
		reflectedLight.indirectSpecular *= computeSpecularOcclusion( dotNV, ambientOcclusion, material.roughness );
	#endif
#endif`,Do=`#ifdef USE_AOMAP
	uniform sampler2D aoMap;
	uniform float aoMapIntensity;
#endif`,wo=`#ifdef USE_BATCHING
	#if ! defined( GL_ANGLE_multi_draw )
	#define gl_DrawID _gl_DrawID
	uniform int _gl_DrawID;
	#endif
	uniform highp sampler2D batchingTexture;
	uniform highp usampler2D batchingIdTexture;
	mat4 getBatchingMatrix( const in float i ) {
		int size = textureSize( batchingTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( batchingTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( batchingTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( batchingTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( batchingTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
	float getIndirectIndex( const in int i ) {
		int size = textureSize( batchingIdTexture, 0 ).x;
		int x = i % size;
		int y = i / size;
		return float( texelFetch( batchingIdTexture, ivec2( x, y ), 0 ).r );
	}
#endif
#ifdef USE_BATCHING_COLOR
	uniform sampler2D batchingColorTexture;
	vec3 getBatchingColor( const in float i ) {
		int size = textureSize( batchingColorTexture, 0 ).x;
		int j = int( i );
		int x = j % size;
		int y = j / size;
		return texelFetch( batchingColorTexture, ivec2( x, y ), 0 ).rgb;
	}
#endif`,Io=`#ifdef USE_BATCHING
	mat4 batchingMatrix = getBatchingMatrix( getIndirectIndex( gl_DrawID ) );
#endif`,yo=`vec3 transformed = vec3( position );
#ifdef USE_ALPHAHASH
	vPosition = vec3( position );
#endif`,No=`vec3 objectNormal = vec3( normal );
#ifdef USE_TANGENT
	vec3 objectTangent = vec3( tangent.xyz );
#endif`,Oo=`float G_BlinnPhong_Implicit( ) {
	return 0.25;
}
float D_BlinnPhong( const in float shininess, const in float dotNH ) {
	return RECIPROCAL_PI * ( shininess * 0.5 + 1.0 ) * pow( dotNH, shininess );
}
vec3 BRDF_BlinnPhong( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in vec3 specularColor, const in float shininess ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( specularColor, 1.0, dotVH );
	float G = G_BlinnPhong_Implicit( );
	float D = D_BlinnPhong( shininess, dotNH );
	return F * ( G * D );
} // validated`,Fo=`#ifdef USE_IRIDESCENCE
	const mat3 XYZ_TO_REC709 = mat3(
		 3.2404542, -0.9692660,  0.0556434,
		-1.5371385,  1.8760108, -0.2040259,
		-0.4985314,  0.0415560,  1.0572252
	);
	vec3 Fresnel0ToIor( vec3 fresnel0 ) {
		vec3 sqrtF0 = sqrt( fresnel0 );
		return ( vec3( 1.0 ) + sqrtF0 ) / ( vec3( 1.0 ) - sqrtF0 );
	}
	vec3 IorToFresnel0( vec3 transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - vec3( incidentIor ) ) / ( transmittedIor + vec3( incidentIor ) ) );
	}
	float IorToFresnel0( float transmittedIor, float incidentIor ) {
		return pow2( ( transmittedIor - incidentIor ) / ( transmittedIor + incidentIor ));
	}
	vec3 evalSensitivity( float OPD, vec3 shift ) {
		float phase = 2.0 * PI * OPD * 1.0e-9;
		vec3 val = vec3( 5.4856e-13, 4.4201e-13, 5.2481e-13 );
		vec3 pos = vec3( 1.6810e+06, 1.7953e+06, 2.2084e+06 );
		vec3 var = vec3( 4.3278e+09, 9.3046e+09, 6.6121e+09 );
		vec3 xyz = val * sqrt( 2.0 * PI * var ) * cos( pos * phase + shift ) * exp( - pow2( phase ) * var );
		xyz.x += 9.7470e-14 * sqrt( 2.0 * PI * 4.5282e+09 ) * cos( 2.2399e+06 * phase + shift[ 0 ] ) * exp( - 4.5282e+09 * pow2( phase ) );
		xyz /= 1.0685e-7;
		vec3 rgb = XYZ_TO_REC709 * xyz;
		return rgb;
	}
	vec3 evalIridescence( float outsideIOR, float eta2, float cosTheta1, float thinFilmThickness, vec3 baseF0 ) {
		vec3 I;
		float iridescenceIOR = mix( outsideIOR, eta2, smoothstep( 0.0, 0.03, thinFilmThickness ) );
		float sinTheta2Sq = pow2( outsideIOR / iridescenceIOR ) * ( 1.0 - pow2( cosTheta1 ) );
		float cosTheta2Sq = 1.0 - sinTheta2Sq;
		if ( cosTheta2Sq < 0.0 ) {
			return vec3( 1.0 );
		}
		float cosTheta2 = sqrt( cosTheta2Sq );
		float R0 = IorToFresnel0( iridescenceIOR, outsideIOR );
		float R12 = F_Schlick( R0, 1.0, cosTheta1 );
		float T121 = 1.0 - R12;
		float phi12 = 0.0;
		if ( iridescenceIOR < outsideIOR ) phi12 = PI;
		float phi21 = PI - phi12;
		vec3 baseIOR = Fresnel0ToIor( clamp( baseF0, 0.0, 0.9999 ) );		vec3 R1 = IorToFresnel0( baseIOR, iridescenceIOR );
		vec3 R23 = F_Schlick( R1, 1.0, cosTheta2 );
		vec3 phi23 = vec3( 0.0 );
		if ( baseIOR[ 0 ] < iridescenceIOR ) phi23[ 0 ] = PI;
		if ( baseIOR[ 1 ] < iridescenceIOR ) phi23[ 1 ] = PI;
		if ( baseIOR[ 2 ] < iridescenceIOR ) phi23[ 2 ] = PI;
		float OPD = 2.0 * iridescenceIOR * thinFilmThickness * cosTheta2;
		vec3 phi = vec3( phi21 ) + phi23;
		vec3 R123 = clamp( R12 * R23, 1e-5, 0.9999 );
		vec3 r123 = sqrt( R123 );
		vec3 Rs = pow2( T121 ) * R23 / ( vec3( 1.0 ) - R123 );
		vec3 C0 = R12 + Rs;
		I = C0;
		vec3 Cm = Rs - T121;
		for ( int m = 1; m <= 2; ++ m ) {
			Cm *= r123;
			vec3 Sm = 2.0 * evalSensitivity( float( m ) * OPD, float( m ) * phi );
			I += Cm * Sm;
		}
		return max( I, vec3( 0.0 ) );
	}
#endif`,Bo=`#ifdef USE_BUMPMAP
	uniform sampler2D bumpMap;
	uniform float bumpScale;
	vec2 dHdxy_fwd() {
		vec2 dSTdx = dFdx( vBumpMapUv );
		vec2 dSTdy = dFdy( vBumpMapUv );
		float Hll = bumpScale * texture2D( bumpMap, vBumpMapUv ).x;
		float dBx = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdx ).x - Hll;
		float dBy = bumpScale * texture2D( bumpMap, vBumpMapUv + dSTdy ).x - Hll;
		return vec2( dBx, dBy );
	}
	vec3 perturbNormalArb( vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection ) {
		vec3 vSigmaX = normalize( dFdx( surf_pos.xyz ) );
		vec3 vSigmaY = normalize( dFdy( surf_pos.xyz ) );
		vec3 vN = surf_norm;
		vec3 R1 = cross( vSigmaY, vN );
		vec3 R2 = cross( vN, vSigmaX );
		float fDet = dot( vSigmaX, R1 ) * faceDirection;
		vec3 vGrad = sign( fDet ) * ( dHdxy.x * R1 + dHdxy.y * R2 );
		return normalize( abs( fDet ) * surf_norm - vGrad );
	}
#endif`,Go=`#if NUM_CLIPPING_PLANES > 0
	vec4 plane;
	#ifdef ALPHA_TO_COVERAGE
		float distanceToPlane, distanceGradient;
		float clipOpacity = 1.0;
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
			distanceGradient = fwidth( distanceToPlane ) / 2.0;
			clipOpacity *= smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			if ( clipOpacity == 0.0 ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			float unionClipOpacity = 1.0;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				distanceToPlane = - dot( vClipPosition, plane.xyz ) + plane.w;
				distanceGradient = fwidth( distanceToPlane ) / 2.0;
				unionClipOpacity *= 1.0 - smoothstep( - distanceGradient, distanceGradient, distanceToPlane );
			}
			#pragma unroll_loop_end
			clipOpacity *= 1.0 - unionClipOpacity;
		#endif
		diffuseColor.a *= clipOpacity;
		if ( diffuseColor.a == 0.0 ) discard;
	#else
		#pragma unroll_loop_start
		for ( int i = 0; i < UNION_CLIPPING_PLANES; i ++ ) {
			plane = clippingPlanes[ i ];
			if ( dot( vClipPosition, plane.xyz ) > plane.w ) discard;
		}
		#pragma unroll_loop_end
		#if UNION_CLIPPING_PLANES < NUM_CLIPPING_PLANES
			bool clipped = true;
			#pragma unroll_loop_start
			for ( int i = UNION_CLIPPING_PLANES; i < NUM_CLIPPING_PLANES; i ++ ) {
				plane = clippingPlanes[ i ];
				clipped = ( dot( vClipPosition, plane.xyz ) > plane.w ) && clipped;
			}
			#pragma unroll_loop_end
			if ( clipped ) discard;
		#endif
	#endif
#endif`,Ho=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
	uniform vec4 clippingPlanes[ NUM_CLIPPING_PLANES ];
#endif`,Vo=`#if NUM_CLIPPING_PLANES > 0
	varying vec3 vClipPosition;
#endif`,ko=`#if NUM_CLIPPING_PLANES > 0
	vClipPosition = - mvPosition.xyz;
#endif`,zo=`#if defined( USE_COLOR_ALPHA )
	diffuseColor *= vColor;
#elif defined( USE_COLOR )
	diffuseColor.rgb *= vColor;
#endif`,Wo=`#if defined( USE_COLOR_ALPHA )
	varying vec4 vColor;
#elif defined( USE_COLOR )
	varying vec3 vColor;
#endif`,Xo=`#if defined( USE_COLOR_ALPHA )
	varying vec4 vColor;
#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	varying vec3 vColor;
#endif`,Yo=`#if defined( USE_COLOR_ALPHA )
	vColor = vec4( 1.0 );
#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
	vColor = vec3( 1.0 );
#endif
#ifdef USE_COLOR
	vColor *= color;
#endif
#ifdef USE_INSTANCING_COLOR
	vColor.xyz *= instanceColor.xyz;
#endif
#ifdef USE_BATCHING_COLOR
	vec3 batchingColor = getBatchingColor( getIndirectIndex( gl_DrawID ) );
	vColor.xyz *= batchingColor.xyz;
#endif`,qo=`#define PI 3.141592653589793
#define PI2 6.283185307179586
#define PI_HALF 1.5707963267948966
#define RECIPROCAL_PI 0.3183098861837907
#define RECIPROCAL_PI2 0.15915494309189535
#define EPSILON 1e-6
#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
#define whiteComplement( a ) ( 1.0 - saturate( a ) )
float pow2( const in float x ) { return x*x; }
vec3 pow2( const in vec3 x ) { return x*x; }
float pow3( const in float x ) { return x*x*x; }
float pow4( const in float x ) { float x2 = x*x; return x2*x2; }
float max3( const in vec3 v ) { return max( max( v.x, v.y ), v.z ); }
float average( const in vec3 v ) { return dot( v, vec3( 0.3333333 ) ); }
highp float rand( const in vec2 uv ) {
	const highp float a = 12.9898, b = 78.233, c = 43758.5453;
	highp float dt = dot( uv.xy, vec2( a,b ) ), sn = mod( dt, PI );
	return fract( sin( sn ) * c );
}
#ifdef HIGH_PRECISION
	float precisionSafeLength( vec3 v ) { return length( v ); }
#else
	float precisionSafeLength( vec3 v ) {
		float maxComponent = max3( abs( v ) );
		return length( v / maxComponent ) * maxComponent;
	}
#endif
struct IncidentLight {
	vec3 color;
	vec3 direction;
	bool visible;
};
struct ReflectedLight {
	vec3 directDiffuse;
	vec3 directSpecular;
	vec3 indirectDiffuse;
	vec3 indirectSpecular;
};
#ifdef USE_ALPHAHASH
	varying vec3 vPosition;
#endif
vec3 transformDirection( in vec3 dir, in mat4 matrix ) {
	return normalize( ( matrix * vec4( dir, 0.0 ) ).xyz );
}
vec3 inverseTransformDirection( in vec3 dir, in mat4 matrix ) {
	return normalize( ( vec4( dir, 0.0 ) * matrix ).xyz );
}
mat3 transposeMat3( const in mat3 m ) {
	mat3 tmp;
	tmp[ 0 ] = vec3( m[ 0 ].x, m[ 1 ].x, m[ 2 ].x );
	tmp[ 1 ] = vec3( m[ 0 ].y, m[ 1 ].y, m[ 2 ].y );
	tmp[ 2 ] = vec3( m[ 0 ].z, m[ 1 ].z, m[ 2 ].z );
	return tmp;
}
bool isPerspectiveMatrix( mat4 m ) {
	return m[ 2 ][ 3 ] == - 1.0;
}
vec2 equirectUv( in vec3 dir ) {
	float u = atan( dir.z, dir.x ) * RECIPROCAL_PI2 + 0.5;
	float v = asin( clamp( dir.y, - 1.0, 1.0 ) ) * RECIPROCAL_PI + 0.5;
	return vec2( u, v );
}
vec3 BRDF_Lambert( const in vec3 diffuseColor ) {
	return RECIPROCAL_PI * diffuseColor;
}
vec3 F_Schlick( const in vec3 f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
}
float F_Schlick( const in float f0, const in float f90, const in float dotVH ) {
	float fresnel = exp2( ( - 5.55473 * dotVH - 6.98316 ) * dotVH );
	return f0 * ( 1.0 - fresnel ) + ( f90 * fresnel );
} // validated`,Ko=`#ifdef ENVMAP_TYPE_CUBE_UV
	#define cubeUV_minMipLevel 4.0
	#define cubeUV_minTileSize 16.0
	float getFace( vec3 direction ) {
		vec3 absDirection = abs( direction );
		float face = - 1.0;
		if ( absDirection.x > absDirection.z ) {
			if ( absDirection.x > absDirection.y )
				face = direction.x > 0.0 ? 0.0 : 3.0;
			else
				face = direction.y > 0.0 ? 1.0 : 4.0;
		} else {
			if ( absDirection.z > absDirection.y )
				face = direction.z > 0.0 ? 2.0 : 5.0;
			else
				face = direction.y > 0.0 ? 1.0 : 4.0;
		}
		return face;
	}
	vec2 getUV( vec3 direction, float face ) {
		vec2 uv;
		if ( face == 0.0 ) {
			uv = vec2( direction.z, direction.y ) / abs( direction.x );
		} else if ( face == 1.0 ) {
			uv = vec2( - direction.x, - direction.z ) / abs( direction.y );
		} else if ( face == 2.0 ) {
			uv = vec2( - direction.x, direction.y ) / abs( direction.z );
		} else if ( face == 3.0 ) {
			uv = vec2( - direction.z, direction.y ) / abs( direction.x );
		} else if ( face == 4.0 ) {
			uv = vec2( - direction.x, direction.z ) / abs( direction.y );
		} else {
			uv = vec2( direction.x, direction.y ) / abs( direction.z );
		}
		return 0.5 * ( uv + 1.0 );
	}
	vec3 bilinearCubeUV( sampler2D envMap, vec3 direction, float mipInt ) {
		float face = getFace( direction );
		float filterInt = max( cubeUV_minMipLevel - mipInt, 0.0 );
		mipInt = max( mipInt, cubeUV_minMipLevel );
		float faceSize = exp2( mipInt );
		highp vec2 uv = getUV( direction, face ) * ( faceSize - 2.0 ) + 1.0;
		if ( face > 2.0 ) {
			uv.y += faceSize;
			face -= 3.0;
		}
		uv.x += face * faceSize;
		uv.x += filterInt * 3.0 * cubeUV_minTileSize;
		uv.y += 4.0 * ( exp2( CUBEUV_MAX_MIP ) - faceSize );
		uv.x *= CUBEUV_TEXEL_WIDTH;
		uv.y *= CUBEUV_TEXEL_HEIGHT;
		#ifdef texture2DGradEXT
			return texture2DGradEXT( envMap, uv, vec2( 0.0 ), vec2( 0.0 ) ).rgb;
		#else
			return texture2D( envMap, uv ).rgb;
		#endif
	}
	#define cubeUV_r0 1.0
	#define cubeUV_m0 - 2.0
	#define cubeUV_r1 0.8
	#define cubeUV_m1 - 1.0
	#define cubeUV_r4 0.4
	#define cubeUV_m4 2.0
	#define cubeUV_r5 0.305
	#define cubeUV_m5 3.0
	#define cubeUV_r6 0.21
	#define cubeUV_m6 4.0
	float roughnessToMip( float roughness ) {
		float mip = 0.0;
		if ( roughness >= cubeUV_r1 ) {
			mip = ( cubeUV_r0 - roughness ) * ( cubeUV_m1 - cubeUV_m0 ) / ( cubeUV_r0 - cubeUV_r1 ) + cubeUV_m0;
		} else if ( roughness >= cubeUV_r4 ) {
			mip = ( cubeUV_r1 - roughness ) * ( cubeUV_m4 - cubeUV_m1 ) / ( cubeUV_r1 - cubeUV_r4 ) + cubeUV_m1;
		} else if ( roughness >= cubeUV_r5 ) {
			mip = ( cubeUV_r4 - roughness ) * ( cubeUV_m5 - cubeUV_m4 ) / ( cubeUV_r4 - cubeUV_r5 ) + cubeUV_m4;
		} else if ( roughness >= cubeUV_r6 ) {
			mip = ( cubeUV_r5 - roughness ) * ( cubeUV_m6 - cubeUV_m5 ) / ( cubeUV_r5 - cubeUV_r6 ) + cubeUV_m5;
		} else {
			mip = - 2.0 * log2( 1.16 * roughness );		}
		return mip;
	}
	vec4 textureCubeUV( sampler2D envMap, vec3 sampleDir, float roughness ) {
		float mip = clamp( roughnessToMip( roughness ), cubeUV_m0, CUBEUV_MAX_MIP );
		float mipF = fract( mip );
		float mipInt = floor( mip );
		vec3 color0 = bilinearCubeUV( envMap, sampleDir, mipInt );
		if ( mipF == 0.0 ) {
			return vec4( color0, 1.0 );
		} else {
			vec3 color1 = bilinearCubeUV( envMap, sampleDir, mipInt + 1.0 );
			return vec4( mix( color0, color1, mipF ), 1.0 );
		}
	}
#endif`,$o=`vec3 transformedNormal = objectNormal;
#ifdef USE_TANGENT
	vec3 transformedTangent = objectTangent;
#endif
#ifdef USE_BATCHING
	mat3 bm = mat3( batchingMatrix );
	transformedNormal /= vec3( dot( bm[ 0 ], bm[ 0 ] ), dot( bm[ 1 ], bm[ 1 ] ), dot( bm[ 2 ], bm[ 2 ] ) );
	transformedNormal = bm * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = bm * transformedTangent;
	#endif
#endif
#ifdef USE_INSTANCING
	mat3 im = mat3( instanceMatrix );
	transformedNormal /= vec3( dot( im[ 0 ], im[ 0 ] ), dot( im[ 1 ], im[ 1 ] ), dot( im[ 2 ], im[ 2 ] ) );
	transformedNormal = im * transformedNormal;
	#ifdef USE_TANGENT
		transformedTangent = im * transformedTangent;
	#endif
#endif
transformedNormal = normalMatrix * transformedNormal;
#ifdef FLIP_SIDED
	transformedNormal = - transformedNormal;
#endif
#ifdef USE_TANGENT
	transformedTangent = ( modelViewMatrix * vec4( transformedTangent, 0.0 ) ).xyz;
	#ifdef FLIP_SIDED
		transformedTangent = - transformedTangent;
	#endif
#endif`,Zo=`#ifdef USE_DISPLACEMENTMAP
	uniform sampler2D displacementMap;
	uniform float displacementScale;
	uniform float displacementBias;
#endif`,Qo=`#ifdef USE_DISPLACEMENTMAP
	transformed += normalize( objectNormal ) * ( texture2D( displacementMap, vDisplacementMapUv ).x * displacementScale + displacementBias );
#endif`,Jo=`#ifdef USE_EMISSIVEMAP
	vec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );
	#ifdef DECODE_VIDEO_TEXTURE_EMISSIVE
		emissiveColor = sRGBTransferEOTF( emissiveColor );
	#endif
	totalEmissiveRadiance *= emissiveColor.rgb;
#endif`,jo=`#ifdef USE_EMISSIVEMAP
	uniform sampler2D emissiveMap;
#endif`,es="gl_FragColor = linearToOutputTexel( gl_FragColor );",ts=`vec4 LinearTransferOETF( in vec4 value ) {
	return value;
}
vec4 sRGBTransferEOTF( in vec4 value ) {
	return vec4( mix( pow( value.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), value.rgb * 0.0773993808, vec3( lessThanEqual( value.rgb, vec3( 0.04045 ) ) ) ), value.a );
}
vec4 sRGBTransferOETF( in vec4 value ) {
	return vec4( mix( pow( value.rgb, vec3( 0.41666 ) ) * 1.055 - vec3( 0.055 ), value.rgb * 12.92, vec3( lessThanEqual( value.rgb, vec3( 0.0031308 ) ) ) ), value.a );
}`,ns=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vec3 cameraToFrag;
		if ( isOrthographic ) {
			cameraToFrag = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToFrag = normalize( vWorldPosition - cameraPosition );
		}
		vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vec3 reflectVec = reflect( cameraToFrag, worldNormal );
		#else
			vec3 reflectVec = refract( cameraToFrag, worldNormal, refractionRatio );
		#endif
	#else
		vec3 reflectVec = vReflect;
	#endif
	#ifdef ENVMAP_TYPE_CUBE
		vec4 envColor = textureCube( envMap, envMapRotation * vec3( flipEnvMap * reflectVec.x, reflectVec.yz ) );
	#else
		vec4 envColor = vec4( 0.0 );
	#endif
	#ifdef ENVMAP_BLENDING_MULTIPLY
		outgoingLight = mix( outgoingLight, outgoingLight * envColor.xyz, specularStrength * reflectivity );
	#elif defined( ENVMAP_BLENDING_MIX )
		outgoingLight = mix( outgoingLight, envColor.xyz, specularStrength * reflectivity );
	#elif defined( ENVMAP_BLENDING_ADD )
		outgoingLight += envColor.xyz * specularStrength * reflectivity;
	#endif
#endif`,is=`#ifdef USE_ENVMAP
	uniform float envMapIntensity;
	uniform float flipEnvMap;
	uniform mat3 envMapRotation;
	#ifdef ENVMAP_TYPE_CUBE
		uniform samplerCube envMap;
	#else
		uniform sampler2D envMap;
	#endif
	
#endif`,rs=`#ifdef USE_ENVMAP
	uniform float reflectivity;
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		varying vec3 vWorldPosition;
		uniform float refractionRatio;
	#else
		varying vec3 vReflect;
	#endif
#endif`,as=`#ifdef USE_ENVMAP
	#if defined( USE_BUMPMAP ) || defined( USE_NORMALMAP ) || defined( PHONG ) || defined( LAMBERT )
		#define ENV_WORLDPOS
	#endif
	#ifdef ENV_WORLDPOS
		
		varying vec3 vWorldPosition;
	#else
		varying vec3 vReflect;
		uniform float refractionRatio;
	#endif
#endif`,os=`#ifdef USE_ENVMAP
	#ifdef ENV_WORLDPOS
		vWorldPosition = worldPosition.xyz;
	#else
		vec3 cameraToVertex;
		if ( isOrthographic ) {
			cameraToVertex = normalize( vec3( - viewMatrix[ 0 ][ 2 ], - viewMatrix[ 1 ][ 2 ], - viewMatrix[ 2 ][ 2 ] ) );
		} else {
			cameraToVertex = normalize( worldPosition.xyz - cameraPosition );
		}
		vec3 worldNormal = inverseTransformDirection( transformedNormal, viewMatrix );
		#ifdef ENVMAP_MODE_REFLECTION
			vReflect = reflect( cameraToVertex, worldNormal );
		#else
			vReflect = refract( cameraToVertex, worldNormal, refractionRatio );
		#endif
	#endif
#endif`,ss=`#ifdef USE_FOG
	vFogDepth = - mvPosition.z;
#endif`,cs=`#ifdef USE_FOG
	varying float vFogDepth;
#endif`,ls=`#ifdef USE_FOG
	#ifdef FOG_EXP2
		float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
	#else
		float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
	#endif
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`,fs=`#ifdef USE_FOG
	uniform vec3 fogColor;
	varying float vFogDepth;
	#ifdef FOG_EXP2
		uniform float fogDensity;
	#else
		uniform float fogNear;
		uniform float fogFar;
	#endif
#endif`,ds=`#ifdef USE_GRADIENTMAP
	uniform sampler2D gradientMap;
#endif
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
	float dotNL = dot( normal, lightDirection );
	vec2 coord = vec2( dotNL * 0.5 + 0.5, 0.0 );
	#ifdef USE_GRADIENTMAP
		return vec3( texture2D( gradientMap, coord ).r );
	#else
		vec2 fw = fwidth( coord ) * 0.5;
		return mix( vec3( 0.7 ), vec3( 1.0 ), smoothstep( 0.7 - fw.x, 0.7 + fw.x, coord.x ) );
	#endif
}`,us=`#ifdef USE_LIGHTMAP
	uniform sampler2D lightMap;
	uniform float lightMapIntensity;
#endif`,ps=`LambertMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularStrength = specularStrength;`,hs=`varying vec3 vViewPosition;
struct LambertMaterial {
	vec3 diffuseColor;
	float specularStrength;
};
void RE_Direct_Lambert( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Lambert( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Lambert
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Lambert`,ms=`uniform bool receiveShadow;
uniform vec3 ambientLightColor;
#if defined( USE_LIGHT_PROBES )
	uniform vec3 lightProbe[ 9 ];
#endif
vec3 shGetIrradianceAt( in vec3 normal, in vec3 shCoefficients[ 9 ] ) {
	float x = normal.x, y = normal.y, z = normal.z;
	vec3 result = shCoefficients[ 0 ] * 0.886227;
	result += shCoefficients[ 1 ] * 2.0 * 0.511664 * y;
	result += shCoefficients[ 2 ] * 2.0 * 0.511664 * z;
	result += shCoefficients[ 3 ] * 2.0 * 0.511664 * x;
	result += shCoefficients[ 4 ] * 2.0 * 0.429043 * x * y;
	result += shCoefficients[ 5 ] * 2.0 * 0.429043 * y * z;
	result += shCoefficients[ 6 ] * ( 0.743125 * z * z - 0.247708 );
	result += shCoefficients[ 7 ] * 2.0 * 0.429043 * x * z;
	result += shCoefficients[ 8 ] * 0.429043 * ( x * x - y * y );
	return result;
}
vec3 getLightProbeIrradiance( const in vec3 lightProbe[ 9 ], const in vec3 normal ) {
	vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
	vec3 irradiance = shGetIrradianceAt( worldNormal, lightProbe );
	return irradiance;
}
vec3 getAmbientLightIrradiance( const in vec3 ambientLightColor ) {
	vec3 irradiance = ambientLightColor;
	return irradiance;
}
float getDistanceAttenuation( const in float lightDistance, const in float cutoffDistance, const in float decayExponent ) {
	float distanceFalloff = 1.0 / max( pow( lightDistance, decayExponent ), 0.01 );
	if ( cutoffDistance > 0.0 ) {
		distanceFalloff *= pow2( saturate( 1.0 - pow4( lightDistance / cutoffDistance ) ) );
	}
	return distanceFalloff;
}
float getSpotAttenuation( const in float coneCosine, const in float penumbraCosine, const in float angleCosine ) {
	return smoothstep( coneCosine, penumbraCosine, angleCosine );
}
#if NUM_DIR_LIGHTS > 0
	struct DirectionalLight {
		vec3 direction;
		vec3 color;
	};
	uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];
	void getDirectionalLightInfo( const in DirectionalLight directionalLight, out IncidentLight light ) {
		light.color = directionalLight.color;
		light.direction = directionalLight.direction;
		light.visible = true;
	}
#endif
#if NUM_POINT_LIGHTS > 0
	struct PointLight {
		vec3 position;
		vec3 color;
		float distance;
		float decay;
	};
	uniform PointLight pointLights[ NUM_POINT_LIGHTS ];
	void getPointLightInfo( const in PointLight pointLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = pointLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float lightDistance = length( lVector );
		light.color = pointLight.color;
		light.color *= getDistanceAttenuation( lightDistance, pointLight.distance, pointLight.decay );
		light.visible = ( light.color != vec3( 0.0 ) );
	}
#endif
#if NUM_SPOT_LIGHTS > 0
	struct SpotLight {
		vec3 position;
		vec3 direction;
		vec3 color;
		float distance;
		float decay;
		float coneCos;
		float penumbraCos;
	};
	uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];
	void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {
		vec3 lVector = spotLight.position - geometryPosition;
		light.direction = normalize( lVector );
		float angleCos = dot( light.direction, spotLight.direction );
		float spotAttenuation = getSpotAttenuation( spotLight.coneCos, spotLight.penumbraCos, angleCos );
		if ( spotAttenuation > 0.0 ) {
			float lightDistance = length( lVector );
			light.color = spotLight.color * spotAttenuation;
			light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );
			light.visible = ( light.color != vec3( 0.0 ) );
		} else {
			light.color = vec3( 0.0 );
			light.visible = false;
		}
	}
#endif
#if NUM_RECT_AREA_LIGHTS > 0
	struct RectAreaLight {
		vec3 color;
		vec3 position;
		vec3 halfWidth;
		vec3 halfHeight;
	};
	uniform sampler2D ltc_1;	uniform sampler2D ltc_2;
	uniform RectAreaLight rectAreaLights[ NUM_RECT_AREA_LIGHTS ];
#endif
#if NUM_HEMI_LIGHTS > 0
	struct HemisphereLight {
		vec3 direction;
		vec3 skyColor;
		vec3 groundColor;
	};
	uniform HemisphereLight hemisphereLights[ NUM_HEMI_LIGHTS ];
	vec3 getHemisphereLightIrradiance( const in HemisphereLight hemiLight, const in vec3 normal ) {
		float dotNL = dot( normal, hemiLight.direction );
		float hemiDiffuseWeight = 0.5 * dotNL + 0.5;
		vec3 irradiance = mix( hemiLight.groundColor, hemiLight.skyColor, hemiDiffuseWeight );
		return irradiance;
	}
#endif`,_s=`#ifdef USE_ENVMAP
	vec3 getIBLIrradiance( const in vec3 normal ) {
		#ifdef ENVMAP_TYPE_CUBE_UV
			vec3 worldNormal = inverseTransformDirection( normal, viewMatrix );
			vec4 envMapColor = textureCubeUV( envMap, envMapRotation * worldNormal, 1.0 );
			return PI * envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	vec3 getIBLRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness ) {
		#ifdef ENVMAP_TYPE_CUBE_UV
			vec3 reflectVec = reflect( - viewDir, normal );
			reflectVec = normalize( mix( reflectVec, normal, roughness * roughness) );
			reflectVec = inverseTransformDirection( reflectVec, viewMatrix );
			vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );
			return envMapColor.rgb * envMapIntensity;
		#else
			return vec3( 0.0 );
		#endif
	}
	#ifdef USE_ANISOTROPY
		vec3 getIBLAnisotropyRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 bitangent, const in float anisotropy ) {
			#ifdef ENVMAP_TYPE_CUBE_UV
				vec3 bentNormal = cross( bitangent, viewDir );
				bentNormal = normalize( cross( bentNormal, bitangent ) );
				bentNormal = normalize( mix( bentNormal, normal, pow2( pow2( 1.0 - anisotropy * ( 1.0 - roughness ) ) ) ) );
				return getIBLRadiance( viewDir, bentNormal, roughness );
			#else
				return vec3( 0.0 );
			#endif
		}
	#endif
#endif`,gs=`ToonMaterial material;
material.diffuseColor = diffuseColor.rgb;`,vs=`varying vec3 vViewPosition;
struct ToonMaterial {
	vec3 diffuseColor;
};
void RE_Direct_Toon( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	vec3 irradiance = getGradientIrradiance( geometryNormal, directLight.direction ) * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Toon( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in ToonMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_Toon
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Toon`,Es=`BlinnPhongMaterial material;
material.diffuseColor = diffuseColor.rgb;
material.specularColor = specular;
material.specularShininess = shininess;
material.specularStrength = specularStrength;`,Ss=`varying vec3 vViewPosition;
struct BlinnPhongMaterial {
	vec3 diffuseColor;
	vec3 specularColor;
	float specularShininess;
	float specularStrength;
};
void RE_Direct_BlinnPhong( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
	reflectedLight.directSpecular += irradiance * BRDF_BlinnPhong( directLight.direction, geometryViewDir, geometryNormal, material.specularColor, material.specularShininess ) * material.specularStrength;
}
void RE_IndirectDiffuse_BlinnPhong( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in BlinnPhongMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
#define RE_Direct				RE_Direct_BlinnPhong
#define RE_IndirectDiffuse		RE_IndirectDiffuse_BlinnPhong`,Ms=`PhysicalMaterial material;
material.diffuseColor = diffuseColor.rgb * ( 1.0 - metalnessFactor );
vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );
float geometryRoughness = max( max( dxy.x, dxy.y ), dxy.z );
material.roughness = max( roughnessFactor, 0.0525 );material.roughness += geometryRoughness;
material.roughness = min( material.roughness, 1.0 );
#ifdef IOR
	material.ior = ior;
	#ifdef USE_SPECULAR
		float specularIntensityFactor = specularIntensity;
		vec3 specularColorFactor = specularColor;
		#ifdef USE_SPECULAR_COLORMAP
			specularColorFactor *= texture2D( specularColorMap, vSpecularColorMapUv ).rgb;
		#endif
		#ifdef USE_SPECULAR_INTENSITYMAP
			specularIntensityFactor *= texture2D( specularIntensityMap, vSpecularIntensityMapUv ).a;
		#endif
		material.specularF90 = mix( specularIntensityFactor, 1.0, metalnessFactor );
	#else
		float specularIntensityFactor = 1.0;
		vec3 specularColorFactor = vec3( 1.0 );
		material.specularF90 = 1.0;
	#endif
	material.specularColor = mix( min( pow2( ( material.ior - 1.0 ) / ( material.ior + 1.0 ) ) * specularColorFactor, vec3( 1.0 ) ) * specularIntensityFactor, diffuseColor.rgb, metalnessFactor );
#else
	material.specularColor = mix( vec3( 0.04 ), diffuseColor.rgb, metalnessFactor );
	material.specularF90 = 1.0;
#endif
#ifdef USE_CLEARCOAT
	material.clearcoat = clearcoat;
	material.clearcoatRoughness = clearcoatRoughness;
	material.clearcoatF0 = vec3( 0.04 );
	material.clearcoatF90 = 1.0;
	#ifdef USE_CLEARCOATMAP
		material.clearcoat *= texture2D( clearcoatMap, vClearcoatMapUv ).x;
	#endif
	#ifdef USE_CLEARCOAT_ROUGHNESSMAP
		material.clearcoatRoughness *= texture2D( clearcoatRoughnessMap, vClearcoatRoughnessMapUv ).y;
	#endif
	material.clearcoat = saturate( material.clearcoat );	material.clearcoatRoughness = max( material.clearcoatRoughness, 0.0525 );
	material.clearcoatRoughness += geometryRoughness;
	material.clearcoatRoughness = min( material.clearcoatRoughness, 1.0 );
#endif
#ifdef USE_DISPERSION
	material.dispersion = dispersion;
#endif
#ifdef USE_IRIDESCENCE
	material.iridescence = iridescence;
	material.iridescenceIOR = iridescenceIOR;
	#ifdef USE_IRIDESCENCEMAP
		material.iridescence *= texture2D( iridescenceMap, vIridescenceMapUv ).r;
	#endif
	#ifdef USE_IRIDESCENCE_THICKNESSMAP
		material.iridescenceThickness = (iridescenceThicknessMaximum - iridescenceThicknessMinimum) * texture2D( iridescenceThicknessMap, vIridescenceThicknessMapUv ).g + iridescenceThicknessMinimum;
	#else
		material.iridescenceThickness = iridescenceThicknessMaximum;
	#endif
#endif
#ifdef USE_SHEEN
	material.sheenColor = sheenColor;
	#ifdef USE_SHEEN_COLORMAP
		material.sheenColor *= texture2D( sheenColorMap, vSheenColorMapUv ).rgb;
	#endif
	material.sheenRoughness = clamp( sheenRoughness, 0.07, 1.0 );
	#ifdef USE_SHEEN_ROUGHNESSMAP
		material.sheenRoughness *= texture2D( sheenRoughnessMap, vSheenRoughnessMapUv ).a;
	#endif
#endif
#ifdef USE_ANISOTROPY
	#ifdef USE_ANISOTROPYMAP
		mat2 anisotropyMat = mat2( anisotropyVector.x, anisotropyVector.y, - anisotropyVector.y, anisotropyVector.x );
		vec3 anisotropyPolar = texture2D( anisotropyMap, vAnisotropyMapUv ).rgb;
		vec2 anisotropyV = anisotropyMat * normalize( 2.0 * anisotropyPolar.rg - vec2( 1.0 ) ) * anisotropyPolar.b;
	#else
		vec2 anisotropyV = anisotropyVector;
	#endif
	material.anisotropy = length( anisotropyV );
	if( material.anisotropy == 0.0 ) {
		anisotropyV = vec2( 1.0, 0.0 );
	} else {
		anisotropyV /= material.anisotropy;
		material.anisotropy = saturate( material.anisotropy );
	}
	material.alphaT = mix( pow2( material.roughness ), 1.0, pow2( material.anisotropy ) );
	material.anisotropyT = tbn[ 0 ] * anisotropyV.x + tbn[ 1 ] * anisotropyV.y;
	material.anisotropyB = tbn[ 1 ] * anisotropyV.x - tbn[ 0 ] * anisotropyV.y;
#endif`,Ts=`struct PhysicalMaterial {
	vec3 diffuseColor;
	float roughness;
	vec3 specularColor;
	float specularF90;
	float dispersion;
	#ifdef USE_CLEARCOAT
		float clearcoat;
		float clearcoatRoughness;
		vec3 clearcoatF0;
		float clearcoatF90;
	#endif
	#ifdef USE_IRIDESCENCE
		float iridescence;
		float iridescenceIOR;
		float iridescenceThickness;
		vec3 iridescenceFresnel;
		vec3 iridescenceF0;
	#endif
	#ifdef USE_SHEEN
		vec3 sheenColor;
		float sheenRoughness;
	#endif
	#ifdef IOR
		float ior;
	#endif
	#ifdef USE_TRANSMISSION
		float transmission;
		float transmissionAlpha;
		float thickness;
		float attenuationDistance;
		vec3 attenuationColor;
	#endif
	#ifdef USE_ANISOTROPY
		float anisotropy;
		float alphaT;
		vec3 anisotropyT;
		vec3 anisotropyB;
	#endif
};
vec3 clearcoatSpecularDirect = vec3( 0.0 );
vec3 clearcoatSpecularIndirect = vec3( 0.0 );
vec3 sheenSpecularDirect = vec3( 0.0 );
vec3 sheenSpecularIndirect = vec3(0.0 );
vec3 Schlick_to_F0( const in vec3 f, const in float f90, const in float dotVH ) {
    float x = clamp( 1.0 - dotVH, 0.0, 1.0 );
    float x2 = x * x;
    float x5 = clamp( x * x2 * x2, 0.0, 0.9999 );
    return ( f - vec3( f90 ) * x5 ) / ( 1.0 - x5 );
}
float V_GGX_SmithCorrelated( const in float alpha, const in float dotNL, const in float dotNV ) {
	float a2 = pow2( alpha );
	float gv = dotNL * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNV ) );
	float gl = dotNV * sqrt( a2 + ( 1.0 - a2 ) * pow2( dotNL ) );
	return 0.5 / max( gv + gl, EPSILON );
}
float D_GGX( const in float alpha, const in float dotNH ) {
	float a2 = pow2( alpha );
	float denom = pow2( dotNH ) * ( a2 - 1.0 ) + 1.0;
	return RECIPROCAL_PI * a2 / pow2( denom );
}
#ifdef USE_ANISOTROPY
	float V_GGX_SmithCorrelated_Anisotropic( const in float alphaT, const in float alphaB, const in float dotTV, const in float dotBV, const in float dotTL, const in float dotBL, const in float dotNV, const in float dotNL ) {
		float gv = dotNL * length( vec3( alphaT * dotTV, alphaB * dotBV, dotNV ) );
		float gl = dotNV * length( vec3( alphaT * dotTL, alphaB * dotBL, dotNL ) );
		float v = 0.5 / ( gv + gl );
		return saturate(v);
	}
	float D_GGX_Anisotropic( const in float alphaT, const in float alphaB, const in float dotNH, const in float dotTH, const in float dotBH ) {
		float a2 = alphaT * alphaB;
		highp vec3 v = vec3( alphaB * dotTH, alphaT * dotBH, a2 * dotNH );
		highp float v2 = dot( v, v );
		float w2 = a2 / v2;
		return RECIPROCAL_PI * a2 * pow2 ( w2 );
	}
#endif
#ifdef USE_CLEARCOAT
	vec3 BRDF_GGX_Clearcoat( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material) {
		vec3 f0 = material.clearcoatF0;
		float f90 = material.clearcoatF90;
		float roughness = material.clearcoatRoughness;
		float alpha = pow2( roughness );
		vec3 halfDir = normalize( lightDir + viewDir );
		float dotNL = saturate( dot( normal, lightDir ) );
		float dotNV = saturate( dot( normal, viewDir ) );
		float dotNH = saturate( dot( normal, halfDir ) );
		float dotVH = saturate( dot( viewDir, halfDir ) );
		vec3 F = F_Schlick( f0, f90, dotVH );
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
		return F * ( V * D );
	}
#endif
vec3 BRDF_GGX( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, const in PhysicalMaterial material ) {
	vec3 f0 = material.specularColor;
	float f90 = material.specularF90;
	float roughness = material.roughness;
	float alpha = pow2( roughness );
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float dotVH = saturate( dot( viewDir, halfDir ) );
	vec3 F = F_Schlick( f0, f90, dotVH );
	#ifdef USE_IRIDESCENCE
		F = mix( F, material.iridescenceFresnel, material.iridescence );
	#endif
	#ifdef USE_ANISOTROPY
		float dotTL = dot( material.anisotropyT, lightDir );
		float dotTV = dot( material.anisotropyT, viewDir );
		float dotTH = dot( material.anisotropyT, halfDir );
		float dotBL = dot( material.anisotropyB, lightDir );
		float dotBV = dot( material.anisotropyB, viewDir );
		float dotBH = dot( material.anisotropyB, halfDir );
		float V = V_GGX_SmithCorrelated_Anisotropic( material.alphaT, alpha, dotTV, dotBV, dotTL, dotBL, dotNV, dotNL );
		float D = D_GGX_Anisotropic( material.alphaT, alpha, dotNH, dotTH, dotBH );
	#else
		float V = V_GGX_SmithCorrelated( alpha, dotNL, dotNV );
		float D = D_GGX( alpha, dotNH );
	#endif
	return F * ( V * D );
}
vec2 LTC_Uv( const in vec3 N, const in vec3 V, const in float roughness ) {
	const float LUT_SIZE = 64.0;
	const float LUT_SCALE = ( LUT_SIZE - 1.0 ) / LUT_SIZE;
	const float LUT_BIAS = 0.5 / LUT_SIZE;
	float dotNV = saturate( dot( N, V ) );
	vec2 uv = vec2( roughness, sqrt( 1.0 - dotNV ) );
	uv = uv * LUT_SCALE + LUT_BIAS;
	return uv;
}
float LTC_ClippedSphereFormFactor( const in vec3 f ) {
	float l = length( f );
	return max( ( l * l + f.z ) / ( l + 1.0 ), 0.0 );
}
vec3 LTC_EdgeVectorFormFactor( const in vec3 v1, const in vec3 v2 ) {
	float x = dot( v1, v2 );
	float y = abs( x );
	float a = 0.8543985 + ( 0.4965155 + 0.0145206 * y ) * y;
	float b = 3.4175940 + ( 4.1616724 + y ) * y;
	float v = a / b;
	float theta_sintheta = ( x > 0.0 ) ? v : 0.5 * inversesqrt( max( 1.0 - x * x, 1e-7 ) ) - v;
	return cross( v1, v2 ) * theta_sintheta;
}
vec3 LTC_Evaluate( const in vec3 N, const in vec3 V, const in vec3 P, const in mat3 mInv, const in vec3 rectCoords[ 4 ] ) {
	vec3 v1 = rectCoords[ 1 ] - rectCoords[ 0 ];
	vec3 v2 = rectCoords[ 3 ] - rectCoords[ 0 ];
	vec3 lightNormal = cross( v1, v2 );
	if( dot( lightNormal, P - rectCoords[ 0 ] ) < 0.0 ) return vec3( 0.0 );
	vec3 T1, T2;
	T1 = normalize( V - N * dot( V, N ) );
	T2 = - cross( N, T1 );
	mat3 mat = mInv * transposeMat3( mat3( T1, T2, N ) );
	vec3 coords[ 4 ];
	coords[ 0 ] = mat * ( rectCoords[ 0 ] - P );
	coords[ 1 ] = mat * ( rectCoords[ 1 ] - P );
	coords[ 2 ] = mat * ( rectCoords[ 2 ] - P );
	coords[ 3 ] = mat * ( rectCoords[ 3 ] - P );
	coords[ 0 ] = normalize( coords[ 0 ] );
	coords[ 1 ] = normalize( coords[ 1 ] );
	coords[ 2 ] = normalize( coords[ 2 ] );
	coords[ 3 ] = normalize( coords[ 3 ] );
	vec3 vectorFormFactor = vec3( 0.0 );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 0 ], coords[ 1 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 1 ], coords[ 2 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 2 ], coords[ 3 ] );
	vectorFormFactor += LTC_EdgeVectorFormFactor( coords[ 3 ], coords[ 0 ] );
	float result = LTC_ClippedSphereFormFactor( vectorFormFactor );
	return vec3( result );
}
#if defined( USE_SHEEN )
float D_Charlie( float roughness, float dotNH ) {
	float alpha = pow2( roughness );
	float invAlpha = 1.0 / alpha;
	float cos2h = dotNH * dotNH;
	float sin2h = max( 1.0 - cos2h, 0.0078125 );
	return ( 2.0 + invAlpha ) * pow( sin2h, invAlpha * 0.5 ) / ( 2.0 * PI );
}
float V_Neubelt( float dotNV, float dotNL ) {
	return saturate( 1.0 / ( 4.0 * ( dotNL + dotNV - dotNL * dotNV ) ) );
}
vec3 BRDF_Sheen( const in vec3 lightDir, const in vec3 viewDir, const in vec3 normal, vec3 sheenColor, const in float sheenRoughness ) {
	vec3 halfDir = normalize( lightDir + viewDir );
	float dotNL = saturate( dot( normal, lightDir ) );
	float dotNV = saturate( dot( normal, viewDir ) );
	float dotNH = saturate( dot( normal, halfDir ) );
	float D = D_Charlie( sheenRoughness, dotNH );
	float V = V_Neubelt( dotNV, dotNL );
	return sheenColor * ( D * V );
}
#endif
float IBLSheenBRDF( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	float r2 = roughness * roughness;
	float a = roughness < 0.25 ? -339.2 * r2 + 161.4 * roughness - 25.9 : -8.48 * r2 + 14.3 * roughness - 9.95;
	float b = roughness < 0.25 ? 44.0 * r2 - 23.7 * roughness + 3.26 : 1.97 * r2 - 3.27 * roughness + 0.72;
	float DG = exp( a * dotNV + b ) + ( roughness < 0.25 ? 0.0 : 0.1 * ( roughness - 0.25 ) );
	return saturate( DG * RECIPROCAL_PI );
}
vec2 DFGApprox( const in vec3 normal, const in vec3 viewDir, const in float roughness ) {
	float dotNV = saturate( dot( normal, viewDir ) );
	const vec4 c0 = vec4( - 1, - 0.0275, - 0.572, 0.022 );
	const vec4 c1 = vec4( 1, 0.0425, 1.04, - 0.04 );
	vec4 r = roughness * c0 + c1;
	float a004 = min( r.x * r.x, exp2( - 9.28 * dotNV ) ) * r.x + r.y;
	vec2 fab = vec2( - 1.04, 1.04 ) * a004 + r.zw;
	return fab;
}
vec3 EnvironmentBRDF( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness ) {
	vec2 fab = DFGApprox( normal, viewDir, roughness );
	return specularColor * fab.x + specularF90 * fab.y;
}
#ifdef USE_IRIDESCENCE
void computeMultiscatteringIridescence( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float iridescence, const in vec3 iridescenceF0, const in float roughness, inout vec3 singleScatter, inout vec3 multiScatter ) {
#else
void computeMultiscattering( const in vec3 normal, const in vec3 viewDir, const in vec3 specularColor, const in float specularF90, const in float roughness, inout vec3 singleScatter, inout vec3 multiScatter ) {
#endif
	vec2 fab = DFGApprox( normal, viewDir, roughness );
	#ifdef USE_IRIDESCENCE
		vec3 Fr = mix( specularColor, iridescenceF0, iridescence );
	#else
		vec3 Fr = specularColor;
	#endif
	vec3 FssEss = Fr * fab.x + specularF90 * fab.y;
	float Ess = fab.x + fab.y;
	float Ems = 1.0 - Ess;
	vec3 Favg = Fr + ( 1.0 - Fr ) * 0.047619;	vec3 Fms = FssEss * Favg / ( 1.0 - Ems * Favg );
	singleScatter += FssEss;
	multiScatter += Fms * Ems;
}
#if NUM_RECT_AREA_LIGHTS > 0
	void RE_Direct_RectArea_Physical( const in RectAreaLight rectAreaLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
		vec3 normal = geometryNormal;
		vec3 viewDir = geometryViewDir;
		vec3 position = geometryPosition;
		vec3 lightPos = rectAreaLight.position;
		vec3 halfWidth = rectAreaLight.halfWidth;
		vec3 halfHeight = rectAreaLight.halfHeight;
		vec3 lightColor = rectAreaLight.color;
		float roughness = material.roughness;
		vec3 rectCoords[ 4 ];
		rectCoords[ 0 ] = lightPos + halfWidth - halfHeight;		rectCoords[ 1 ] = lightPos - halfWidth - halfHeight;
		rectCoords[ 2 ] = lightPos - halfWidth + halfHeight;
		rectCoords[ 3 ] = lightPos + halfWidth + halfHeight;
		vec2 uv = LTC_Uv( normal, viewDir, roughness );
		vec4 t1 = texture2D( ltc_1, uv );
		vec4 t2 = texture2D( ltc_2, uv );
		mat3 mInv = mat3(
			vec3( t1.x, 0, t1.y ),
			vec3(    0, 1,    0 ),
			vec3( t1.z, 0, t1.w )
		);
		vec3 fresnel = ( material.specularColor * t2.x + ( vec3( 1.0 ) - material.specularColor ) * t2.y );
		reflectedLight.directSpecular += lightColor * fresnel * LTC_Evaluate( normal, viewDir, position, mInv, rectCoords );
		reflectedLight.directDiffuse += lightColor * material.diffuseColor * LTC_Evaluate( normal, viewDir, position, mat3( 1.0 ), rectCoords );
	}
#endif
void RE_Direct_Physical( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	float dotNL = saturate( dot( geometryNormal, directLight.direction ) );
	vec3 irradiance = dotNL * directLight.color;
	#ifdef USE_CLEARCOAT
		float dotNLcc = saturate( dot( geometryClearcoatNormal, directLight.direction ) );
		vec3 ccIrradiance = dotNLcc * directLight.color;
		clearcoatSpecularDirect += ccIrradiance * BRDF_GGX_Clearcoat( directLight.direction, geometryViewDir, geometryClearcoatNormal, material );
	#endif
	#ifdef USE_SHEEN
		sheenSpecularDirect += irradiance * BRDF_Sheen( directLight.direction, geometryViewDir, geometryNormal, material.sheenColor, material.sheenRoughness );
	#endif
	reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );
	reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectDiffuse_Physical( const in vec3 irradiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
	reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );
}
void RE_IndirectSpecular_Physical( const in vec3 radiance, const in vec3 irradiance, const in vec3 clearcoatRadiance, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
	#ifdef USE_CLEARCOAT
		clearcoatSpecularIndirect += clearcoatRadiance * EnvironmentBRDF( geometryClearcoatNormal, geometryViewDir, material.clearcoatF0, material.clearcoatF90, material.clearcoatRoughness );
	#endif
	#ifdef USE_SHEEN
		sheenSpecularIndirect += irradiance * material.sheenColor * IBLSheenBRDF( geometryNormal, geometryViewDir, material.sheenRoughness );
	#endif
	vec3 singleScattering = vec3( 0.0 );
	vec3 multiScattering = vec3( 0.0 );
	vec3 cosineWeightedIrradiance = irradiance * RECIPROCAL_PI;
	#ifdef USE_IRIDESCENCE
		computeMultiscatteringIridescence( geometryNormal, geometryViewDir, material.specularColor, material.specularF90, material.iridescence, material.iridescenceFresnel, material.roughness, singleScattering, multiScattering );
	#else
		computeMultiscattering( geometryNormal, geometryViewDir, material.specularColor, material.specularF90, material.roughness, singleScattering, multiScattering );
	#endif
	vec3 totalScattering = singleScattering + multiScattering;
	vec3 diffuse = material.diffuseColor * ( 1.0 - max( max( totalScattering.r, totalScattering.g ), totalScattering.b ) );
	reflectedLight.indirectSpecular += radiance * singleScattering;
	reflectedLight.indirectSpecular += multiScattering * cosineWeightedIrradiance;
	reflectedLight.indirectDiffuse += diffuse * cosineWeightedIrradiance;
}
#define RE_Direct				RE_Direct_Physical
#define RE_Direct_RectArea		RE_Direct_RectArea_Physical
#define RE_IndirectDiffuse		RE_IndirectDiffuse_Physical
#define RE_IndirectSpecular		RE_IndirectSpecular_Physical
float computeSpecularOcclusion( const in float dotNV, const in float ambientOcclusion, const in float roughness ) {
	return saturate( pow( dotNV + ambientOcclusion, exp2( - 16.0 * roughness - 1.0 ) ) - 1.0 + ambientOcclusion );
}`,xs=`
vec3 geometryPosition = - vViewPosition;
vec3 geometryNormal = normal;
vec3 geometryViewDir = ( isOrthographic ) ? vec3( 0, 0, 1 ) : normalize( vViewPosition );
vec3 geometryClearcoatNormal = vec3( 0.0 );
#ifdef USE_CLEARCOAT
	geometryClearcoatNormal = clearcoatNormal;
#endif
#ifdef USE_IRIDESCENCE
	float dotNVi = saturate( dot( normal, geometryViewDir ) );
	if ( material.iridescenceThickness == 0.0 ) {
		material.iridescence = 0.0;
	} else {
		material.iridescence = saturate( material.iridescence );
	}
	if ( material.iridescence > 0.0 ) {
		material.iridescenceFresnel = evalIridescence( 1.0, material.iridescenceIOR, dotNVi, material.iridescenceThickness, material.specularColor );
		material.iridescenceF0 = Schlick_to_F0( material.iridescenceFresnel, 1.0, dotNVi );
	}
#endif
IncidentLight directLight;
#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
	PointLight pointLight;
	#if defined( USE_SHADOWMAP ) && NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
		pointLight = pointLights[ i ];
		getPointLightInfo( pointLight, geometryPosition, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_POINT_LIGHT_SHADOWS )
		pointLightShadow = pointLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getPointShadow( pointShadowMap[ i ], pointLightShadow.shadowMapSize, pointLightShadow.shadowIntensity, pointLightShadow.shadowBias, pointLightShadow.shadowRadius, vPointShadowCoord[ i ], pointLightShadow.shadowCameraNear, pointLightShadow.shadowCameraFar ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )
	SpotLight spotLight;
	vec4 spotColor;
	vec3 spotLightCoord;
	bool inSpotLightMap;
	#if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
		spotLight = spotLights[ i ];
		getSpotLightInfo( spotLight, geometryPosition, directLight );
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#define SPOT_LIGHT_MAP_INDEX UNROLLED_LOOP_INDEX
		#elif ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		#define SPOT_LIGHT_MAP_INDEX NUM_SPOT_LIGHT_MAPS
		#else
		#define SPOT_LIGHT_MAP_INDEX ( UNROLLED_LOOP_INDEX - NUM_SPOT_LIGHT_SHADOWS + NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS )
		#endif
		#if ( SPOT_LIGHT_MAP_INDEX < NUM_SPOT_LIGHT_MAPS )
			spotLightCoord = vSpotLightCoord[ i ].xyz / vSpotLightCoord[ i ].w;
			inSpotLightMap = all( lessThan( abs( spotLightCoord * 2. - 1. ), vec3( 1.0 ) ) );
			spotColor = texture2D( spotLightMap[ SPOT_LIGHT_MAP_INDEX ], spotLightCoord.xy );
			directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;
		#endif
		#undef SPOT_LIGHT_MAP_INDEX
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		spotLightShadow = spotLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( spotShadowMap[ i ], spotLightShadow.shadowMapSize, spotLightShadow.shadowIntensity, spotLightShadow.shadowBias, spotLightShadow.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
	DirectionalLight directionalLight;
	#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLightShadow;
	#endif
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {
		directionalLight = directionalLights[ i ];
		getDirectionalLightInfo( directionalLight, directLight );
		#if defined( USE_SHADOWMAP ) && ( UNROLLED_LOOP_INDEX < NUM_DIR_LIGHT_SHADOWS )
		directionalLightShadow = directionalLightShadows[ i ];
		directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
		#endif
		RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )
	RectAreaLight rectAreaLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_RECT_AREA_LIGHTS; i ++ ) {
		rectAreaLight = rectAreaLights[ i ];
		RE_Direct_RectArea( rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
	}
	#pragma unroll_loop_end
#endif
#if defined( RE_IndirectDiffuse )
	vec3 iblIrradiance = vec3( 0.0 );
	vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
	#if defined( USE_LIGHT_PROBES )
		irradiance += getLightProbeIrradiance( lightProbe, geometryNormal );
	#endif
	#if ( NUM_HEMI_LIGHTS > 0 )
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_HEMI_LIGHTS; i ++ ) {
			irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );
		}
		#pragma unroll_loop_end
	#endif
#endif
#if defined( RE_IndirectSpecular )
	vec3 radiance = vec3( 0.0 );
	vec3 clearcoatRadiance = vec3( 0.0 );
#endif`,As=`#if defined( RE_IndirectDiffuse )
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		vec3 lightMapIrradiance = lightMapTexel.rgb * lightMapIntensity;
		irradiance += lightMapIrradiance;
	#endif
	#if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( ENVMAP_TYPE_CUBE_UV )
		iblIrradiance += getIBLIrradiance( geometryNormal );
	#endif
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
	#ifdef USE_ANISOTROPY
		radiance += getIBLAnisotropyRadiance( geometryViewDir, geometryNormal, material.roughness, material.anisotropyB, material.anisotropy );
	#else
		radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
	#endif
	#ifdef USE_CLEARCOAT
		clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
	#endif
#endif`,Rs=`#if defined( RE_IndirectDiffuse )
	RE_IndirectDiffuse( irradiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
#if defined( RE_IndirectSpecular )
	RE_IndirectSpecular( radiance, iblIrradiance, clearcoatRadiance, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif`,Cs=`#if defined( USE_LOGDEPTHBUF )
	gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2( vFragDepth ) * logDepthBufFC * 0.5;
#endif`,bs=`#if defined( USE_LOGDEPTHBUF )
	uniform float logDepthBufFC;
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,Ps=`#ifdef USE_LOGDEPTHBUF
	varying float vFragDepth;
	varying float vIsPerspective;
#endif`,Ls=`#ifdef USE_LOGDEPTHBUF
	vFragDepth = 1.0 + gl_Position.w;
	vIsPerspective = float( isPerspectiveMatrix( projectionMatrix ) );
#endif`,Us=`#ifdef USE_MAP
	vec4 sampledDiffuseColor = texture2D( map, vMapUv );
	#ifdef DECODE_VIDEO_TEXTURE
		sampledDiffuseColor = sRGBTransferEOTF( sampledDiffuseColor );
	#endif
	diffuseColor *= sampledDiffuseColor;
#endif`,Ds=`#ifdef USE_MAP
	uniform sampler2D map;
#endif`,ws=`#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
	#if defined( USE_POINTS_UV )
		vec2 uv = vUv;
	#else
		vec2 uv = ( uvTransform * vec3( gl_PointCoord.x, 1.0 - gl_PointCoord.y, 1 ) ).xy;
	#endif
#endif
#ifdef USE_MAP
	diffuseColor *= texture2D( map, uv );
#endif
#ifdef USE_ALPHAMAP
	diffuseColor.a *= texture2D( alphaMap, uv ).g;
#endif`,Is=`#if defined( USE_POINTS_UV )
	varying vec2 vUv;
#else
	#if defined( USE_MAP ) || defined( USE_ALPHAMAP )
		uniform mat3 uvTransform;
	#endif
#endif
#ifdef USE_MAP
	uniform sampler2D map;
#endif
#ifdef USE_ALPHAMAP
	uniform sampler2D alphaMap;
#endif`,ys=`float metalnessFactor = metalness;
#ifdef USE_METALNESSMAP
	vec4 texelMetalness = texture2D( metalnessMap, vMetalnessMapUv );
	metalnessFactor *= texelMetalness.b;
#endif`,Ns=`#ifdef USE_METALNESSMAP
	uniform sampler2D metalnessMap;
#endif`,Os=`#ifdef USE_INSTANCING_MORPH
	float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	float morphTargetBaseInfluence = texelFetch( morphTexture, ivec2( 0, gl_InstanceID ), 0 ).r;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		morphTargetInfluences[i] =  texelFetch( morphTexture, ivec2( i + 1, gl_InstanceID ), 0 ).r;
	}
#endif`,Fs=`#if defined( USE_MORPHCOLORS )
	vColor *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		#if defined( USE_COLOR_ALPHA )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ) * morphTargetInfluences[ i ];
		#elif defined( USE_COLOR )
			if ( morphTargetInfluences[ i ] != 0.0 ) vColor += getMorph( gl_VertexID, i, 2 ).rgb * morphTargetInfluences[ i ];
		#endif
	}
#endif`,Bs=`#ifdef USE_MORPHNORMALS
	objectNormal *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) objectNormal += getMorph( gl_VertexID, i, 1 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,Gs=`#ifdef USE_MORPHTARGETS
	#ifndef USE_INSTANCING_MORPH
		uniform float morphTargetBaseInfluence;
		uniform float morphTargetInfluences[ MORPHTARGETS_COUNT ];
	#endif
	uniform sampler2DArray morphTargetsTexture;
	uniform ivec2 morphTargetsTextureSize;
	vec4 getMorph( const in int vertexIndex, const in int morphTargetIndex, const in int offset ) {
		int texelIndex = vertexIndex * MORPHTARGETS_TEXTURE_STRIDE + offset;
		int y = texelIndex / morphTargetsTextureSize.x;
		int x = texelIndex - y * morphTargetsTextureSize.x;
		ivec3 morphUV = ivec3( x, y, morphTargetIndex );
		return texelFetch( morphTargetsTexture, morphUV, 0 );
	}
#endif`,Hs=`#ifdef USE_MORPHTARGETS
	transformed *= morphTargetBaseInfluence;
	for ( int i = 0; i < MORPHTARGETS_COUNT; i ++ ) {
		if ( morphTargetInfluences[ i ] != 0.0 ) transformed += getMorph( gl_VertexID, i, 0 ).xyz * morphTargetInfluences[ i ];
	}
#endif`,Vs=`float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
#ifdef FLAT_SHADED
	vec3 fdx = dFdx( vViewPosition );
	vec3 fdy = dFdy( vViewPosition );
	vec3 normal = normalize( cross( fdx, fdy ) );
#else
	vec3 normal = normalize( vNormal );
	#ifdef DOUBLE_SIDED
		normal *= faceDirection;
	#endif
#endif
#if defined( USE_NORMALMAP_TANGENTSPACE ) || defined( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY )
	#ifdef USE_TANGENT
		mat3 tbn = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn = getTangentFrame( - vViewPosition, normal,
		#if defined( USE_NORMALMAP )
			vNormalMapUv
		#elif defined( USE_CLEARCOAT_NORMALMAP )
			vClearcoatNormalMapUv
		#else
			vUv
		#endif
		);
	#endif
	#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )
		tbn[0] *= faceDirection;
		tbn[1] *= faceDirection;
	#endif
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	#ifdef USE_TANGENT
		mat3 tbn2 = mat3( normalize( vTangent ), normalize( vBitangent ), normal );
	#else
		mat3 tbn2 = getTangentFrame( - vViewPosition, normal, vClearcoatNormalMapUv );
	#endif
	#if defined( DOUBLE_SIDED ) && ! defined( FLAT_SHADED )
		tbn2[0] *= faceDirection;
		tbn2[1] *= faceDirection;
	#endif
#endif
vec3 nonPerturbedNormal = normal;`,ks=`#ifdef USE_NORMALMAP_OBJECTSPACE
	normal = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	#ifdef FLIP_SIDED
		normal = - normal;
	#endif
	#ifdef DOUBLE_SIDED
		normal = normal * faceDirection;
	#endif
	normal = normalize( normalMatrix * normal );
#elif defined( USE_NORMALMAP_TANGENTSPACE )
	vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;
	mapN.xy *= normalScale;
	normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
	normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`,zs=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,Ws=`#ifndef FLAT_SHADED
	varying vec3 vNormal;
	#ifdef USE_TANGENT
		varying vec3 vTangent;
		varying vec3 vBitangent;
	#endif
#endif`,Xs=`#ifndef FLAT_SHADED
	vNormal = normalize( transformedNormal );
	#ifdef USE_TANGENT
		vTangent = normalize( transformedTangent );
		vBitangent = normalize( cross( vNormal, vTangent ) * tangent.w );
	#endif
#endif`,Ys=`#ifdef USE_NORMALMAP
	uniform sampler2D normalMap;
	uniform vec2 normalScale;
#endif
#ifdef USE_NORMALMAP_OBJECTSPACE
	uniform mat3 normalMatrix;
#endif
#if ! defined ( USE_TANGENT ) && ( defined ( USE_NORMALMAP_TANGENTSPACE ) || defined ( USE_CLEARCOAT_NORMALMAP ) || defined( USE_ANISOTROPY ) )
	mat3 getTangentFrame( vec3 eye_pos, vec3 surf_norm, vec2 uv ) {
		vec3 q0 = dFdx( eye_pos.xyz );
		vec3 q1 = dFdy( eye_pos.xyz );
		vec2 st0 = dFdx( uv.st );
		vec2 st1 = dFdy( uv.st );
		vec3 N = surf_norm;
		vec3 q1perp = cross( q1, N );
		vec3 q0perp = cross( N, q0 );
		vec3 T = q1perp * st0.x + q0perp * st1.x;
		vec3 B = q1perp * st0.y + q0perp * st1.y;
		float det = max( dot( T, T ), dot( B, B ) );
		float scale = ( det == 0.0 ) ? 0.0 : inversesqrt( det );
		return mat3( T * scale, B * scale, N );
	}
#endif`,qs=`#ifdef USE_CLEARCOAT
	vec3 clearcoatNormal = nonPerturbedNormal;
#endif`,Ks=`#ifdef USE_CLEARCOAT_NORMALMAP
	vec3 clearcoatMapN = texture2D( clearcoatNormalMap, vClearcoatNormalMapUv ).xyz * 2.0 - 1.0;
	clearcoatMapN.xy *= clearcoatNormalScale;
	clearcoatNormal = normalize( tbn2 * clearcoatMapN );
#endif`,$s=`#ifdef USE_CLEARCOATMAP
	uniform sampler2D clearcoatMap;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform sampler2D clearcoatNormalMap;
	uniform vec2 clearcoatNormalScale;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform sampler2D clearcoatRoughnessMap;
#endif`,Zs=`#ifdef USE_IRIDESCENCEMAP
	uniform sampler2D iridescenceMap;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform sampler2D iridescenceThicknessMap;
#endif`,Qs=`#ifdef OPAQUE
diffuseColor.a = 1.0;
#endif
#ifdef USE_TRANSMISSION
diffuseColor.a *= material.transmissionAlpha;
#endif
gl_FragColor = vec4( outgoingLight, diffuseColor.a );`,Js=`vec3 packNormalToRGB( const in vec3 normal ) {
	return normalize( normal ) * 0.5 + 0.5;
}
vec3 unpackRGBToNormal( const in vec3 rgb ) {
	return 2.0 * rgb.xyz - 1.0;
}
const float PackUpscale = 256. / 255.;const float UnpackDownscale = 255. / 256.;const float ShiftRight8 = 1. / 256.;
const float Inv255 = 1. / 255.;
const vec4 PackFactors = vec4( 1.0, 256.0, 256.0 * 256.0, 256.0 * 256.0 * 256.0 );
const vec2 UnpackFactors2 = vec2( UnpackDownscale, 1.0 / PackFactors.g );
const vec3 UnpackFactors3 = vec3( UnpackDownscale / PackFactors.rg, 1.0 / PackFactors.b );
const vec4 UnpackFactors4 = vec4( UnpackDownscale / PackFactors.rgb, 1.0 / PackFactors.a );
vec4 packDepthToRGBA( const in float v ) {
	if( v <= 0.0 )
		return vec4( 0., 0., 0., 0. );
	if( v >= 1.0 )
		return vec4( 1., 1., 1., 1. );
	float vuf;
	float af = modf( v * PackFactors.a, vuf );
	float bf = modf( vuf * ShiftRight8, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec4( vuf * Inv255, gf * PackUpscale, bf * PackUpscale, af );
}
vec3 packDepthToRGB( const in float v ) {
	if( v <= 0.0 )
		return vec3( 0., 0., 0. );
	if( v >= 1.0 )
		return vec3( 1., 1., 1. );
	float vuf;
	float bf = modf( v * PackFactors.b, vuf );
	float gf = modf( vuf * ShiftRight8, vuf );
	return vec3( vuf * Inv255, gf * PackUpscale, bf );
}
vec2 packDepthToRG( const in float v ) {
	if( v <= 0.0 )
		return vec2( 0., 0. );
	if( v >= 1.0 )
		return vec2( 1., 1. );
	float vuf;
	float gf = modf( v * 256., vuf );
	return vec2( vuf * Inv255, gf );
}
float unpackRGBAToDepth( const in vec4 v ) {
	return dot( v, UnpackFactors4 );
}
float unpackRGBToDepth( const in vec3 v ) {
	return dot( v, UnpackFactors3 );
}
float unpackRGToDepth( const in vec2 v ) {
	return v.r * UnpackFactors2.r + v.g * UnpackFactors2.g;
}
vec4 pack2HalfToRGBA( const in vec2 v ) {
	vec4 r = vec4( v.x, fract( v.x * 255.0 ), v.y, fract( v.y * 255.0 ) );
	return vec4( r.x - r.y / 255.0, r.y, r.z - r.w / 255.0, r.w );
}
vec2 unpackRGBATo2Half( const in vec4 v ) {
	return vec2( v.x + ( v.y / 255.0 ), v.z + ( v.w / 255.0 ) );
}
float viewZToOrthographicDepth( const in float viewZ, const in float near, const in float far ) {
	return ( viewZ + near ) / ( near - far );
}
float orthographicDepthToViewZ( const in float depth, const in float near, const in float far ) {
	return depth * ( near - far ) - near;
}
float viewZToPerspectiveDepth( const in float viewZ, const in float near, const in float far ) {
	return ( ( near + viewZ ) * far ) / ( ( far - near ) * viewZ );
}
float perspectiveDepthToViewZ( const in float depth, const in float near, const in float far ) {
	return ( near * far ) / ( ( far - near ) * depth - far );
}`,js=`#ifdef PREMULTIPLIED_ALPHA
	gl_FragColor.rgb *= gl_FragColor.a;
#endif`,ec=`vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
	mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
	mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = modelViewMatrix * mvPosition;
gl_Position = projectionMatrix * mvPosition;`,tc=`#ifdef DITHERING
	gl_FragColor.rgb = dithering( gl_FragColor.rgb );
#endif`,nc=`#ifdef DITHERING
	vec3 dithering( vec3 color ) {
		float grid_position = rand( gl_FragCoord.xy );
		vec3 dither_shift_RGB = vec3( 0.25 / 255.0, -0.25 / 255.0, 0.25 / 255.0 );
		dither_shift_RGB = mix( 2.0 * dither_shift_RGB, -2.0 * dither_shift_RGB, grid_position );
		return color + dither_shift_RGB;
	}
#endif`,ic=`float roughnessFactor = roughness;
#ifdef USE_ROUGHNESSMAP
	vec4 texelRoughness = texture2D( roughnessMap, vRoughnessMapUv );
	roughnessFactor *= texelRoughness.g;
#endif`,rc=`#ifdef USE_ROUGHNESSMAP
	uniform sampler2D roughnessMap;
#endif`,ac=`#if NUM_SPOT_LIGHT_COORDS > 0
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#if NUM_SPOT_LIGHT_MAPS > 0
	uniform sampler2D spotLightMap[ NUM_SPOT_LIGHT_MAPS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_DIR_LIGHT_SHADOWS > 0
		uniform sampler2D directionalShadowMap[ NUM_DIR_LIGHT_SHADOWS ];
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		uniform sampler2D spotShadowMap[ NUM_SPOT_LIGHT_SHADOWS ];
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		uniform sampler2D pointShadowMap[ NUM_POINT_LIGHT_SHADOWS ];
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
	float texture2DCompare( sampler2D depths, vec2 uv, float compare ) {
		return step( compare, unpackRGBAToDepth( texture2D( depths, uv ) ) );
	}
	vec2 texture2DDistribution( sampler2D shadow, vec2 uv ) {
		return unpackRGBATo2Half( texture2D( shadow, uv ) );
	}
	float VSMShadow (sampler2D shadow, vec2 uv, float compare ){
		float occlusion = 1.0;
		vec2 distribution = texture2DDistribution( shadow, uv );
		float hard_shadow = step( compare , distribution.x );
		if (hard_shadow != 1.0 ) {
			float distance = compare - distribution.x ;
			float variance = max( 0.00000, distribution.y * distribution.y );
			float softness_probability = variance / (variance + distance * distance );			softness_probability = clamp( ( softness_probability - 0.3 ) / ( 0.95 - 0.3 ), 0.0, 1.0 );			occlusion = clamp( max( hard_shadow, softness_probability ), 0.0, 1.0 );
		}
		return occlusion;
	}
	float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
		float shadow = 1.0;
		shadowCoord.xyz /= shadowCoord.w;
		shadowCoord.z += shadowBias;
		bool inFrustum = shadowCoord.x >= 0.0 && shadowCoord.x <= 1.0 && shadowCoord.y >= 0.0 && shadowCoord.y <= 1.0;
		bool frustumTest = inFrustum && shadowCoord.z <= 1.0;
		if ( frustumTest ) {
		#if defined( SHADOWMAP_TYPE_PCF )
			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			float dx0 = - texelSize.x * shadowRadius;
			float dy0 = - texelSize.y * shadowRadius;
			float dx1 = + texelSize.x * shadowRadius;
			float dy1 = + texelSize.y * shadowRadius;
			float dx2 = dx0 / 2.0;
			float dy2 = dy0 / 2.0;
			float dx3 = dx1 / 2.0;
			float dy3 = dy1 / 2.0;
			shadow = (
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, dy0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, dy2 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx2, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx3, dy3 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx0, dy1 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( 0.0, dy1 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, shadowCoord.xy + vec2( dx1, dy1 ), shadowCoord.z )
			) * ( 1.0 / 17.0 );
		#elif defined( SHADOWMAP_TYPE_PCF_SOFT )
			vec2 texelSize = vec2( 1.0 ) / shadowMapSize;
			float dx = texelSize.x;
			float dy = texelSize.y;
			vec2 uv = shadowCoord.xy;
			vec2 f = fract( uv * shadowMapSize + 0.5 );
			uv -= f * texelSize;
			shadow = (
				texture2DCompare( shadowMap, uv, shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + vec2( dx, 0.0 ), shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + vec2( 0.0, dy ), shadowCoord.z ) +
				texture2DCompare( shadowMap, uv + texelSize, shadowCoord.z ) +
				mix( texture2DCompare( shadowMap, uv + vec2( -dx, 0.0 ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, 0.0 ), shadowCoord.z ),
					 f.x ) +
				mix( texture2DCompare( shadowMap, uv + vec2( -dx, dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, dy ), shadowCoord.z ),
					 f.x ) +
				mix( texture2DCompare( shadowMap, uv + vec2( 0.0, -dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( 0.0, 2.0 * dy ), shadowCoord.z ),
					 f.y ) +
				mix( texture2DCompare( shadowMap, uv + vec2( dx, -dy ), shadowCoord.z ),
					 texture2DCompare( shadowMap, uv + vec2( dx, 2.0 * dy ), shadowCoord.z ),
					 f.y ) +
				mix( mix( texture2DCompare( shadowMap, uv + vec2( -dx, -dy ), shadowCoord.z ),
						  texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, -dy ), shadowCoord.z ),
						  f.x ),
					 mix( texture2DCompare( shadowMap, uv + vec2( -dx, 2.0 * dy ), shadowCoord.z ),
						  texture2DCompare( shadowMap, uv + vec2( 2.0 * dx, 2.0 * dy ), shadowCoord.z ),
						  f.x ),
					 f.y )
			) * ( 1.0 / 9.0 );
		#elif defined( SHADOWMAP_TYPE_VSM )
			shadow = VSMShadow( shadowMap, shadowCoord.xy, shadowCoord.z );
		#else
			shadow = texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z );
		#endif
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
	vec2 cubeToUV( vec3 v, float texelSizeY ) {
		vec3 absV = abs( v );
		float scaleToCube = 1.0 / max( absV.x, max( absV.y, absV.z ) );
		absV *= scaleToCube;
		v *= scaleToCube * ( 1.0 - 2.0 * texelSizeY );
		vec2 planar = v.xy;
		float almostATexel = 1.5 * texelSizeY;
		float almostOne = 1.0 - almostATexel;
		if ( absV.z >= almostOne ) {
			if ( v.z > 0.0 )
				planar.x = 4.0 - v.x;
		} else if ( absV.x >= almostOne ) {
			float signX = sign( v.x );
			planar.x = v.z * signX + 2.0 * signX;
		} else if ( absV.y >= almostOne ) {
			float signY = sign( v.y );
			planar.x = v.x + 2.0 * signY + 2.0;
			planar.y = v.z * signY - 2.0;
		}
		return vec2( 0.125, 0.25 ) * planar + vec2( 0.375, 0.75 );
	}
	float getPointShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord, float shadowCameraNear, float shadowCameraFar ) {
		float shadow = 1.0;
		vec3 lightToPosition = shadowCoord.xyz;
		
		float lightToPositionLength = length( lightToPosition );
		if ( lightToPositionLength - shadowCameraFar <= 0.0 && lightToPositionLength - shadowCameraNear >= 0.0 ) {
			float dp = ( lightToPositionLength - shadowCameraNear ) / ( shadowCameraFar - shadowCameraNear );			dp += shadowBias;
			vec3 bd3D = normalize( lightToPosition );
			vec2 texelSize = vec2( 1.0 ) / ( shadowMapSize * vec2( 4.0, 2.0 ) );
			#if defined( SHADOWMAP_TYPE_PCF ) || defined( SHADOWMAP_TYPE_PCF_SOFT ) || defined( SHADOWMAP_TYPE_VSM )
				vec2 offset = vec2( - 1, 1 ) * shadowRadius * texelSize.y;
				shadow = (
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xyy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yyy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xyx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yyx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xxy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yxy, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.xxx, texelSize.y ), dp ) +
					texture2DCompare( shadowMap, cubeToUV( bd3D + offset.yxx, texelSize.y ), dp )
				) * ( 1.0 / 9.0 );
			#else
				shadow = texture2DCompare( shadowMap, cubeToUV( bd3D, texelSize.y ), dp );
			#endif
		}
		return mix( 1.0, shadow, shadowIntensity );
	}
#endif`,oc=`#if NUM_SPOT_LIGHT_COORDS > 0
	uniform mat4 spotLightMatrix[ NUM_SPOT_LIGHT_COORDS ];
	varying vec4 vSpotLightCoord[ NUM_SPOT_LIGHT_COORDS ];
#endif
#ifdef USE_SHADOWMAP
	#if NUM_DIR_LIGHT_SHADOWS > 0
		uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
		varying vec4 vDirectionalShadowCoord[ NUM_DIR_LIGHT_SHADOWS ];
		struct DirectionalLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform DirectionalLightShadow directionalLightShadows[ NUM_DIR_LIGHT_SHADOWS ];
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
		struct SpotLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
		};
		uniform SpotLightShadow spotLightShadows[ NUM_SPOT_LIGHT_SHADOWS ];
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		uniform mat4 pointShadowMatrix[ NUM_POINT_LIGHT_SHADOWS ];
		varying vec4 vPointShadowCoord[ NUM_POINT_LIGHT_SHADOWS ];
		struct PointLightShadow {
			float shadowIntensity;
			float shadowBias;
			float shadowNormalBias;
			float shadowRadius;
			vec2 shadowMapSize;
			float shadowCameraNear;
			float shadowCameraFar;
		};
		uniform PointLightShadow pointLightShadows[ NUM_POINT_LIGHT_SHADOWS ];
	#endif
#endif`,sc=`#if ( defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 || NUM_POINT_LIGHT_SHADOWS > 0 ) ) || ( NUM_SPOT_LIGHT_COORDS > 0 )
	vec3 shadowWorldNormal = inverseTransformDirection( transformedNormal, viewMatrix );
	vec4 shadowWorldPosition;
#endif
#if defined( USE_SHADOWMAP )
	#if NUM_DIR_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );
			vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
		#pragma unroll_loop_start
		for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
			shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * pointLightShadows[ i ].shadowNormalBias, 0 );
			vPointShadowCoord[ i ] = pointShadowMatrix[ i ] * shadowWorldPosition;
		}
		#pragma unroll_loop_end
	#endif
#endif
#if NUM_SPOT_LIGHT_COORDS > 0
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_COORDS; i ++ ) {
		shadowWorldPosition = worldPosition;
		#if ( defined( USE_SHADOWMAP ) && UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
			shadowWorldPosition.xyz += shadowWorldNormal * spotLightShadows[ i ].shadowNormalBias;
		#endif
		vSpotLightCoord[ i ] = spotLightMatrix[ i ] * shadowWorldPosition;
	}
	#pragma unroll_loop_end
#endif`,cc=`float getShadowMask() {
	float shadow = 1.0;
	#ifdef USE_SHADOWMAP
	#if NUM_DIR_LIGHT_SHADOWS > 0
	DirectionalLightShadow directionalLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
		directionalLight = directionalLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( directionalShadowMap[ i ], directionalLight.shadowMapSize, directionalLight.shadowIntensity, directionalLight.shadowBias, directionalLight.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_SPOT_LIGHT_SHADOWS > 0
	SpotLightShadow spotLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_SPOT_LIGHT_SHADOWS; i ++ ) {
		spotLight = spotLightShadows[ i ];
		shadow *= receiveShadow ? getShadow( spotShadowMap[ i ], spotLight.shadowMapSize, spotLight.shadowIntensity, spotLight.shadowBias, spotLight.shadowRadius, vSpotLightCoord[ i ] ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#if NUM_POINT_LIGHT_SHADOWS > 0
	PointLightShadow pointLight;
	#pragma unroll_loop_start
	for ( int i = 0; i < NUM_POINT_LIGHT_SHADOWS; i ++ ) {
		pointLight = pointLightShadows[ i ];
		shadow *= receiveShadow ? getPointShadow( pointShadowMap[ i ], pointLight.shadowMapSize, pointLight.shadowIntensity, pointLight.shadowBias, pointLight.shadowRadius, vPointShadowCoord[ i ], pointLight.shadowCameraNear, pointLight.shadowCameraFar ) : 1.0;
	}
	#pragma unroll_loop_end
	#endif
	#endif
	return shadow;
}`,lc=`#ifdef USE_SKINNING
	mat4 boneMatX = getBoneMatrix( skinIndex.x );
	mat4 boneMatY = getBoneMatrix( skinIndex.y );
	mat4 boneMatZ = getBoneMatrix( skinIndex.z );
	mat4 boneMatW = getBoneMatrix( skinIndex.w );
#endif`,fc=`#ifdef USE_SKINNING
	uniform mat4 bindMatrix;
	uniform mat4 bindMatrixInverse;
	uniform highp sampler2D boneTexture;
	mat4 getBoneMatrix( const in float i ) {
		int size = textureSize( boneTexture, 0 ).x;
		int j = int( i ) * 4;
		int x = j % size;
		int y = j / size;
		vec4 v1 = texelFetch( boneTexture, ivec2( x, y ), 0 );
		vec4 v2 = texelFetch( boneTexture, ivec2( x + 1, y ), 0 );
		vec4 v3 = texelFetch( boneTexture, ivec2( x + 2, y ), 0 );
		vec4 v4 = texelFetch( boneTexture, ivec2( x + 3, y ), 0 );
		return mat4( v1, v2, v3, v4 );
	}
#endif`,dc=`#ifdef USE_SKINNING
	vec4 skinVertex = bindMatrix * vec4( transformed, 1.0 );
	vec4 skinned = vec4( 0.0 );
	skinned += boneMatX * skinVertex * skinWeight.x;
	skinned += boneMatY * skinVertex * skinWeight.y;
	skinned += boneMatZ * skinVertex * skinWeight.z;
	skinned += boneMatW * skinVertex * skinWeight.w;
	transformed = ( bindMatrixInverse * skinned ).xyz;
#endif`,uc=`#ifdef USE_SKINNING
	mat4 skinMatrix = mat4( 0.0 );
	skinMatrix += skinWeight.x * boneMatX;
	skinMatrix += skinWeight.y * boneMatY;
	skinMatrix += skinWeight.z * boneMatZ;
	skinMatrix += skinWeight.w * boneMatW;
	skinMatrix = bindMatrixInverse * skinMatrix * bindMatrix;
	objectNormal = vec4( skinMatrix * vec4( objectNormal, 0.0 ) ).xyz;
	#ifdef USE_TANGENT
		objectTangent = vec4( skinMatrix * vec4( objectTangent, 0.0 ) ).xyz;
	#endif
#endif`,pc=`float specularStrength;
#ifdef USE_SPECULARMAP
	vec4 texelSpecular = texture2D( specularMap, vSpecularMapUv );
	specularStrength = texelSpecular.r;
#else
	specularStrength = 1.0;
#endif`,hc=`#ifdef USE_SPECULARMAP
	uniform sampler2D specularMap;
#endif`,mc=`#if defined( TONE_MAPPING )
	gl_FragColor.rgb = toneMapping( gl_FragColor.rgb );
#endif`,_c=`#ifndef saturate
#define saturate( a ) clamp( a, 0.0, 1.0 )
#endif
uniform float toneMappingExposure;
vec3 LinearToneMapping( vec3 color ) {
	return saturate( toneMappingExposure * color );
}
vec3 ReinhardToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	return saturate( color / ( vec3( 1.0 ) + color ) );
}
vec3 CineonToneMapping( vec3 color ) {
	color *= toneMappingExposure;
	color = max( vec3( 0.0 ), color - 0.004 );
	return pow( ( color * ( 6.2 * color + 0.5 ) ) / ( color * ( 6.2 * color + 1.7 ) + 0.06 ), vec3( 2.2 ) );
}
vec3 RRTAndODTFit( vec3 v ) {
	vec3 a = v * ( v + 0.0245786 ) - 0.000090537;
	vec3 b = v * ( 0.983729 * v + 0.4329510 ) + 0.238081;
	return a / b;
}
vec3 ACESFilmicToneMapping( vec3 color ) {
	const mat3 ACESInputMat = mat3(
		vec3( 0.59719, 0.07600, 0.02840 ),		vec3( 0.35458, 0.90834, 0.13383 ),
		vec3( 0.04823, 0.01566, 0.83777 )
	);
	const mat3 ACESOutputMat = mat3(
		vec3(  1.60475, -0.10208, -0.00327 ),		vec3( -0.53108,  1.10813, -0.07276 ),
		vec3( -0.07367, -0.00605,  1.07602 )
	);
	color *= toneMappingExposure / 0.6;
	color = ACESInputMat * color;
	color = RRTAndODTFit( color );
	color = ACESOutputMat * color;
	return saturate( color );
}
const mat3 LINEAR_REC2020_TO_LINEAR_SRGB = mat3(
	vec3( 1.6605, - 0.1246, - 0.0182 ),
	vec3( - 0.5876, 1.1329, - 0.1006 ),
	vec3( - 0.0728, - 0.0083, 1.1187 )
);
const mat3 LINEAR_SRGB_TO_LINEAR_REC2020 = mat3(
	vec3( 0.6274, 0.0691, 0.0164 ),
	vec3( 0.3293, 0.9195, 0.0880 ),
	vec3( 0.0433, 0.0113, 0.8956 )
);
vec3 agxDefaultContrastApprox( vec3 x ) {
	vec3 x2 = x * x;
	vec3 x4 = x2 * x2;
	return + 15.5 * x4 * x2
		- 40.14 * x4 * x
		+ 31.96 * x4
		- 6.868 * x2 * x
		+ 0.4298 * x2
		+ 0.1191 * x
		- 0.00232;
}
vec3 AgXToneMapping( vec3 color ) {
	const mat3 AgXInsetMatrix = mat3(
		vec3( 0.856627153315983, 0.137318972929847, 0.11189821299995 ),
		vec3( 0.0951212405381588, 0.761241990602591, 0.0767994186031903 ),
		vec3( 0.0482516061458583, 0.101439036467562, 0.811302368396859 )
	);
	const mat3 AgXOutsetMatrix = mat3(
		vec3( 1.1271005818144368, - 0.1413297634984383, - 0.14132976349843826 ),
		vec3( - 0.11060664309660323, 1.157823702216272, - 0.11060664309660294 ),
		vec3( - 0.016493938717834573, - 0.016493938717834257, 1.2519364065950405 )
	);
	const float AgxMinEv = - 12.47393;	const float AgxMaxEv = 4.026069;
	color *= toneMappingExposure;
	color = LINEAR_SRGB_TO_LINEAR_REC2020 * color;
	color = AgXInsetMatrix * color;
	color = max( color, 1e-10 );	color = log2( color );
	color = ( color - AgxMinEv ) / ( AgxMaxEv - AgxMinEv );
	color = clamp( color, 0.0, 1.0 );
	color = agxDefaultContrastApprox( color );
	color = AgXOutsetMatrix * color;
	color = pow( max( vec3( 0.0 ), color ), vec3( 2.2 ) );
	color = LINEAR_REC2020_TO_LINEAR_SRGB * color;
	color = clamp( color, 0.0, 1.0 );
	return color;
}
vec3 NeutralToneMapping( vec3 color ) {
	const float StartCompression = 0.8 - 0.04;
	const float Desaturation = 0.15;
	color *= toneMappingExposure;
	float x = min( color.r, min( color.g, color.b ) );
	float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
	color -= offset;
	float peak = max( color.r, max( color.g, color.b ) );
	if ( peak < StartCompression ) return color;
	float d = 1. - StartCompression;
	float newPeak = 1. - d * d / ( peak + d - StartCompression );
	color *= newPeak / peak;
	float g = 1. - 1. / ( Desaturation * ( peak - newPeak ) + 1. );
	return mix( color, vec3( newPeak ), g );
}
vec3 CustomToneMapping( vec3 color ) { return color; }`,gc=`#ifdef USE_TRANSMISSION
	material.transmission = transmission;
	material.transmissionAlpha = 1.0;
	material.thickness = thickness;
	material.attenuationDistance = attenuationDistance;
	material.attenuationColor = attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		material.transmission *= texture2D( transmissionMap, vTransmissionMapUv ).r;
	#endif
	#ifdef USE_THICKNESSMAP
		material.thickness *= texture2D( thicknessMap, vThicknessMapUv ).g;
	#endif
	vec3 pos = vWorldPosition;
	vec3 v = normalize( cameraPosition - pos );
	vec3 n = inverseTransformDirection( normal, viewMatrix );
	vec4 transmitted = getIBLVolumeRefraction(
		n, v, material.roughness, material.diffuseColor, material.specularColor, material.specularF90,
		pos, modelMatrix, viewMatrix, projectionMatrix, material.dispersion, material.ior, material.thickness,
		material.attenuationColor, material.attenuationDistance );
	material.transmissionAlpha = mix( material.transmissionAlpha, transmitted.a, material.transmission );
	totalDiffuse = mix( totalDiffuse, transmitted.rgb, material.transmission );
#endif`,vc=`#ifdef USE_TRANSMISSION
	uniform float transmission;
	uniform float thickness;
	uniform float attenuationDistance;
	uniform vec3 attenuationColor;
	#ifdef USE_TRANSMISSIONMAP
		uniform sampler2D transmissionMap;
	#endif
	#ifdef USE_THICKNESSMAP
		uniform sampler2D thicknessMap;
	#endif
	uniform vec2 transmissionSamplerSize;
	uniform sampler2D transmissionSamplerMap;
	uniform mat4 modelMatrix;
	uniform mat4 projectionMatrix;
	varying vec3 vWorldPosition;
	float w0( float a ) {
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - a + 3.0 ) - 3.0 ) + 1.0 );
	}
	float w1( float a ) {
		return ( 1.0 / 6.0 ) * ( a *  a * ( 3.0 * a - 6.0 ) + 4.0 );
	}
	float w2( float a ){
		return ( 1.0 / 6.0 ) * ( a * ( a * ( - 3.0 * a + 3.0 ) + 3.0 ) + 1.0 );
	}
	float w3( float a ) {
		return ( 1.0 / 6.0 ) * ( a * a * a );
	}
	float g0( float a ) {
		return w0( a ) + w1( a );
	}
	float g1( float a ) {
		return w2( a ) + w3( a );
	}
	float h0( float a ) {
		return - 1.0 + w1( a ) / ( w0( a ) + w1( a ) );
	}
	float h1( float a ) {
		return 1.0 + w3( a ) / ( w2( a ) + w3( a ) );
	}
	vec4 bicubic( sampler2D tex, vec2 uv, vec4 texelSize, float lod ) {
		uv = uv * texelSize.zw + 0.5;
		vec2 iuv = floor( uv );
		vec2 fuv = fract( uv );
		float g0x = g0( fuv.x );
		float g1x = g1( fuv.x );
		float h0x = h0( fuv.x );
		float h1x = h1( fuv.x );
		float h0y = h0( fuv.y );
		float h1y = h1( fuv.y );
		vec2 p0 = ( vec2( iuv.x + h0x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p1 = ( vec2( iuv.x + h1x, iuv.y + h0y ) - 0.5 ) * texelSize.xy;
		vec2 p2 = ( vec2( iuv.x + h0x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		vec2 p3 = ( vec2( iuv.x + h1x, iuv.y + h1y ) - 0.5 ) * texelSize.xy;
		return g0( fuv.y ) * ( g0x * textureLod( tex, p0, lod ) + g1x * textureLod( tex, p1, lod ) ) +
			g1( fuv.y ) * ( g0x * textureLod( tex, p2, lod ) + g1x * textureLod( tex, p3, lod ) );
	}
	vec4 textureBicubic( sampler2D sampler, vec2 uv, float lod ) {
		vec2 fLodSize = vec2( textureSize( sampler, int( lod ) ) );
		vec2 cLodSize = vec2( textureSize( sampler, int( lod + 1.0 ) ) );
		vec2 fLodSizeInv = 1.0 / fLodSize;
		vec2 cLodSizeInv = 1.0 / cLodSize;
		vec4 fSample = bicubic( sampler, uv, vec4( fLodSizeInv, fLodSize ), floor( lod ) );
		vec4 cSample = bicubic( sampler, uv, vec4( cLodSizeInv, cLodSize ), ceil( lod ) );
		return mix( fSample, cSample, fract( lod ) );
	}
	vec3 getVolumeTransmissionRay( const in vec3 n, const in vec3 v, const in float thickness, const in float ior, const in mat4 modelMatrix ) {
		vec3 refractionVector = refract( - v, normalize( n ), 1.0 / ior );
		vec3 modelScale;
		modelScale.x = length( vec3( modelMatrix[ 0 ].xyz ) );
		modelScale.y = length( vec3( modelMatrix[ 1 ].xyz ) );
		modelScale.z = length( vec3( modelMatrix[ 2 ].xyz ) );
		return normalize( refractionVector ) * thickness * modelScale;
	}
	float applyIorToRoughness( const in float roughness, const in float ior ) {
		return roughness * clamp( ior * 2.0 - 2.0, 0.0, 1.0 );
	}
	vec4 getTransmissionSample( const in vec2 fragCoord, const in float roughness, const in float ior ) {
		float lod = log2( transmissionSamplerSize.x ) * applyIorToRoughness( roughness, ior );
		return textureBicubic( transmissionSamplerMap, fragCoord.xy, lod );
	}
	vec3 volumeAttenuation( const in float transmissionDistance, const in vec3 attenuationColor, const in float attenuationDistance ) {
		if ( isinf( attenuationDistance ) ) {
			return vec3( 1.0 );
		} else {
			vec3 attenuationCoefficient = -log( attenuationColor ) / attenuationDistance;
			vec3 transmittance = exp( - attenuationCoefficient * transmissionDistance );			return transmittance;
		}
	}
	vec4 getIBLVolumeRefraction( const in vec3 n, const in vec3 v, const in float roughness, const in vec3 diffuseColor,
		const in vec3 specularColor, const in float specularF90, const in vec3 position, const in mat4 modelMatrix,
		const in mat4 viewMatrix, const in mat4 projMatrix, const in float dispersion, const in float ior, const in float thickness,
		const in vec3 attenuationColor, const in float attenuationDistance ) {
		vec4 transmittedLight;
		vec3 transmittance;
		#ifdef USE_DISPERSION
			float halfSpread = ( ior - 1.0 ) * 0.025 * dispersion;
			vec3 iors = vec3( ior - halfSpread, ior, ior + halfSpread );
			for ( int i = 0; i < 3; i ++ ) {
				vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, iors[ i ], modelMatrix );
				vec3 refractedRayExit = position + transmissionRay;
		
				vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
				vec2 refractionCoords = ndcPos.xy / ndcPos.w;
				refractionCoords += 1.0;
				refractionCoords /= 2.0;
		
				vec4 transmissionSample = getTransmissionSample( refractionCoords, roughness, iors[ i ] );
				transmittedLight[ i ] = transmissionSample[ i ];
				transmittedLight.a += transmissionSample.a;
				transmittance[ i ] = diffuseColor[ i ] * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance )[ i ];
			}
			transmittedLight.a /= 3.0;
		
		#else
		
			vec3 transmissionRay = getVolumeTransmissionRay( n, v, thickness, ior, modelMatrix );
			vec3 refractedRayExit = position + transmissionRay;
			vec4 ndcPos = projMatrix * viewMatrix * vec4( refractedRayExit, 1.0 );
			vec2 refractionCoords = ndcPos.xy / ndcPos.w;
			refractionCoords += 1.0;
			refractionCoords /= 2.0;
			transmittedLight = getTransmissionSample( refractionCoords, roughness, ior );
			transmittance = diffuseColor * volumeAttenuation( length( transmissionRay ), attenuationColor, attenuationDistance );
		
		#endif
		vec3 attenuatedColor = transmittance * transmittedLight.rgb;
		vec3 F = EnvironmentBRDF( n, v, specularColor, specularF90, roughness );
		float transmittanceFactor = ( transmittance.r + transmittance.g + transmittance.b ) / 3.0;
		return vec4( ( 1.0 - F ) * attenuatedColor, 1.0 - ( 1.0 - transmittedLight.a ) * transmittanceFactor );
	}
#endif`,Ec=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_SPECULARMAP
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,Sc=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	varying vec2 vUv;
#endif
#ifdef USE_MAP
	uniform mat3 mapTransform;
	varying vec2 vMapUv;
#endif
#ifdef USE_ALPHAMAP
	uniform mat3 alphaMapTransform;
	varying vec2 vAlphaMapUv;
#endif
#ifdef USE_LIGHTMAP
	uniform mat3 lightMapTransform;
	varying vec2 vLightMapUv;
#endif
#ifdef USE_AOMAP
	uniform mat3 aoMapTransform;
	varying vec2 vAoMapUv;
#endif
#ifdef USE_BUMPMAP
	uniform mat3 bumpMapTransform;
	varying vec2 vBumpMapUv;
#endif
#ifdef USE_NORMALMAP
	uniform mat3 normalMapTransform;
	varying vec2 vNormalMapUv;
#endif
#ifdef USE_DISPLACEMENTMAP
	uniform mat3 displacementMapTransform;
	varying vec2 vDisplacementMapUv;
#endif
#ifdef USE_EMISSIVEMAP
	uniform mat3 emissiveMapTransform;
	varying vec2 vEmissiveMapUv;
#endif
#ifdef USE_METALNESSMAP
	uniform mat3 metalnessMapTransform;
	varying vec2 vMetalnessMapUv;
#endif
#ifdef USE_ROUGHNESSMAP
	uniform mat3 roughnessMapTransform;
	varying vec2 vRoughnessMapUv;
#endif
#ifdef USE_ANISOTROPYMAP
	uniform mat3 anisotropyMapTransform;
	varying vec2 vAnisotropyMapUv;
#endif
#ifdef USE_CLEARCOATMAP
	uniform mat3 clearcoatMapTransform;
	varying vec2 vClearcoatMapUv;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	uniform mat3 clearcoatNormalMapTransform;
	varying vec2 vClearcoatNormalMapUv;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	uniform mat3 clearcoatRoughnessMapTransform;
	varying vec2 vClearcoatRoughnessMapUv;
#endif
#ifdef USE_SHEEN_COLORMAP
	uniform mat3 sheenColorMapTransform;
	varying vec2 vSheenColorMapUv;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	uniform mat3 sheenRoughnessMapTransform;
	varying vec2 vSheenRoughnessMapUv;
#endif
#ifdef USE_IRIDESCENCEMAP
	uniform mat3 iridescenceMapTransform;
	varying vec2 vIridescenceMapUv;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	uniform mat3 iridescenceThicknessMapTransform;
	varying vec2 vIridescenceThicknessMapUv;
#endif
#ifdef USE_SPECULARMAP
	uniform mat3 specularMapTransform;
	varying vec2 vSpecularMapUv;
#endif
#ifdef USE_SPECULAR_COLORMAP
	uniform mat3 specularColorMapTransform;
	varying vec2 vSpecularColorMapUv;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	uniform mat3 specularIntensityMapTransform;
	varying vec2 vSpecularIntensityMapUv;
#endif
#ifdef USE_TRANSMISSIONMAP
	uniform mat3 transmissionMapTransform;
	varying vec2 vTransmissionMapUv;
#endif
#ifdef USE_THICKNESSMAP
	uniform mat3 thicknessMapTransform;
	varying vec2 vThicknessMapUv;
#endif`,Mc=`#if defined( USE_UV ) || defined( USE_ANISOTROPY )
	vUv = vec3( uv, 1 ).xy;
#endif
#ifdef USE_MAP
	vMapUv = ( mapTransform * vec3( MAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ALPHAMAP
	vAlphaMapUv = ( alphaMapTransform * vec3( ALPHAMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_LIGHTMAP
	vLightMapUv = ( lightMapTransform * vec3( LIGHTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_AOMAP
	vAoMapUv = ( aoMapTransform * vec3( AOMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_BUMPMAP
	vBumpMapUv = ( bumpMapTransform * vec3( BUMPMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_NORMALMAP
	vNormalMapUv = ( normalMapTransform * vec3( NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_DISPLACEMENTMAP
	vDisplacementMapUv = ( displacementMapTransform * vec3( DISPLACEMENTMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_EMISSIVEMAP
	vEmissiveMapUv = ( emissiveMapTransform * vec3( EMISSIVEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_METALNESSMAP
	vMetalnessMapUv = ( metalnessMapTransform * vec3( METALNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ROUGHNESSMAP
	vRoughnessMapUv = ( roughnessMapTransform * vec3( ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_ANISOTROPYMAP
	vAnisotropyMapUv = ( anisotropyMapTransform * vec3( ANISOTROPYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOATMAP
	vClearcoatMapUv = ( clearcoatMapTransform * vec3( CLEARCOATMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_NORMALMAP
	vClearcoatNormalMapUv = ( clearcoatNormalMapTransform * vec3( CLEARCOAT_NORMALMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_CLEARCOAT_ROUGHNESSMAP
	vClearcoatRoughnessMapUv = ( clearcoatRoughnessMapTransform * vec3( CLEARCOAT_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCEMAP
	vIridescenceMapUv = ( iridescenceMapTransform * vec3( IRIDESCENCEMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_IRIDESCENCE_THICKNESSMAP
	vIridescenceThicknessMapUv = ( iridescenceThicknessMapTransform * vec3( IRIDESCENCE_THICKNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_COLORMAP
	vSheenColorMapUv = ( sheenColorMapTransform * vec3( SHEEN_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SHEEN_ROUGHNESSMAP
	vSheenRoughnessMapUv = ( sheenRoughnessMapTransform * vec3( SHEEN_ROUGHNESSMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULARMAP
	vSpecularMapUv = ( specularMapTransform * vec3( SPECULARMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_COLORMAP
	vSpecularColorMapUv = ( specularColorMapTransform * vec3( SPECULAR_COLORMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_SPECULAR_INTENSITYMAP
	vSpecularIntensityMapUv = ( specularIntensityMapTransform * vec3( SPECULAR_INTENSITYMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_TRANSMISSIONMAP
	vTransmissionMapUv = ( transmissionMapTransform * vec3( TRANSMISSIONMAP_UV, 1 ) ).xy;
#endif
#ifdef USE_THICKNESSMAP
	vThicknessMapUv = ( thicknessMapTransform * vec3( THICKNESSMAP_UV, 1 ) ).xy;
#endif`,Tc=`#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
	vec4 worldPosition = vec4( transformed, 1.0 );
	#ifdef USE_BATCHING
		worldPosition = batchingMatrix * worldPosition;
	#endif
	#ifdef USE_INSTANCING
		worldPosition = instanceMatrix * worldPosition;
	#endif
	worldPosition = modelMatrix * worldPosition;
#endif`;const xc=`varying vec2 vUv;
uniform mat3 uvTransform;
void main() {
	vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	gl_Position = vec4( position.xy, 1.0, 1.0 );
}`,Ac=`uniform sampler2D t2D;
uniform float backgroundIntensity;
varying vec2 vUv;
void main() {
	vec4 texColor = texture2D( t2D, vUv );
	#ifdef DECODE_VIDEO_TEXTURE
		texColor = vec4( mix( pow( texColor.rgb * 0.9478672986 + vec3( 0.0521327014 ), vec3( 2.4 ) ), texColor.rgb * 0.0773993808, vec3( lessThanEqual( texColor.rgb, vec3( 0.04045 ) ) ) ), texColor.w );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,Rc=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,Cc=`#ifdef ENVMAP_TYPE_CUBE
	uniform samplerCube envMap;
#elif defined( ENVMAP_TYPE_CUBE_UV )
	uniform sampler2D envMap;
#endif
uniform float flipEnvMap;
uniform float backgroundBlurriness;
uniform float backgroundIntensity;
uniform mat3 backgroundRotation;
varying vec3 vWorldDirection;
#include <cube_uv_reflection_fragment>
void main() {
	#ifdef ENVMAP_TYPE_CUBE
		vec4 texColor = textureCube( envMap, backgroundRotation * vec3( flipEnvMap * vWorldDirection.x, vWorldDirection.yz ) );
	#elif defined( ENVMAP_TYPE_CUBE_UV )
		vec4 texColor = textureCubeUV( envMap, backgroundRotation * vWorldDirection, backgroundBlurriness );
	#else
		vec4 texColor = vec4( 0.0, 0.0, 0.0, 1.0 );
	#endif
	texColor.rgb *= backgroundIntensity;
	gl_FragColor = texColor;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,bc=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
	gl_Position.z = gl_Position.w;
}`,Pc=`uniform samplerCube tCube;
uniform float tFlip;
uniform float opacity;
varying vec3 vWorldDirection;
void main() {
	vec4 texColor = textureCube( tCube, vec3( tFlip * vWorldDirection.x, vWorldDirection.yz ) );
	gl_FragColor = texColor;
	gl_FragColor.a *= opacity;
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,Lc=`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
varying vec2 vHighPrecisionZW;
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vHighPrecisionZW = gl_Position.zw;
}`,Uc=`#if DEPTH_PACKING == 3200
	uniform float opacity;
#endif
#include <common>
#include <packing>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
varying vec2 vHighPrecisionZW;
void main() {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#if DEPTH_PACKING == 3200
		diffuseColor.a = opacity;
	#endif
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <logdepthbuf_fragment>
	float fragCoordZ = 0.5 * vHighPrecisionZW[0] / vHighPrecisionZW[1] + 0.5;
	#if DEPTH_PACKING == 3200
		gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );
	#elif DEPTH_PACKING == 3201
		gl_FragColor = packDepthToRGBA( fragCoordZ );
	#elif DEPTH_PACKING == 3202
		gl_FragColor = vec4( packDepthToRGB( fragCoordZ ), 1.0 );
	#elif DEPTH_PACKING == 3203
		gl_FragColor = vec4( packDepthToRG( fragCoordZ ), 0.0, 1.0 );
	#endif
}`,Dc=`#define DISTANCE
varying vec3 vWorldPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <skinbase_vertex>
	#include <morphinstance_vertex>
	#ifdef USE_DISPLACEMENTMAP
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <worldpos_vertex>
	#include <clipping_planes_vertex>
	vWorldPosition = worldPosition.xyz;
}`,wc=`#define DISTANCE
uniform vec3 referencePosition;
uniform float nearDistance;
uniform float farDistance;
varying vec3 vWorldPosition;
#include <common>
#include <packing>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <clipping_planes_pars_fragment>
void main () {
	vec4 diffuseColor = vec4( 1.0 );
	#include <clipping_planes_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	float dist = length( vWorldPosition - referencePosition );
	dist = ( dist - nearDistance ) / ( farDistance - nearDistance );
	dist = saturate( dist );
	gl_FragColor = packDepthToRGBA( dist );
}`,Ic=`varying vec3 vWorldDirection;
#include <common>
void main() {
	vWorldDirection = transformDirection( position, modelMatrix );
	#include <begin_vertex>
	#include <project_vertex>
}`,yc=`uniform sampler2D tEquirect;
varying vec3 vWorldDirection;
#include <common>
void main() {
	vec3 direction = normalize( vWorldDirection );
	vec2 sampleUV = equirectUv( direction );
	gl_FragColor = texture2D( tEquirect, sampleUV );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
}`,Nc=`uniform float scale;
attribute float lineDistance;
varying float vLineDistance;
#include <common>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	vLineDistance = scale * lineDistance;
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,Oc=`uniform vec3 diffuse;
uniform float opacity;
uniform float dashSize;
uniform float totalSize;
varying float vLineDistance;
#include <common>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	if ( mod( vLineDistance, totalSize ) > dashSize ) {
		discard;
	}
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,Fc=`#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#if defined ( USE_ENVMAP ) || defined ( USE_SKINNING )
		#include <beginnormal_vertex>
		#include <morphnormal_vertex>
		#include <skinbase_vertex>
		#include <skinnormal_vertex>
		#include <defaultnormal_vertex>
	#endif
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <fog_vertex>
}`,Bc=`uniform vec3 diffuse;
uniform float opacity;
#ifndef FLAT_SHADED
	varying vec3 vNormal;
#endif
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	#ifdef USE_LIGHTMAP
		vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );
		reflectedLight.indirectDiffuse += lightMapTexel.rgb * lightMapIntensity * RECIPROCAL_PI;
	#else
		reflectedLight.indirectDiffuse += vec3( 1.0 );
	#endif
	#include <aomap_fragment>
	reflectedLight.indirectDiffuse *= diffuseColor.rgb;
	vec3 outgoingLight = reflectedLight.indirectDiffuse;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Gc=`#define LAMBERT
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,Hc=`#define LAMBERT
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_lambert_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_lambert_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Vc=`#define MATCAP
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <color_pars_vertex>
#include <displacementmap_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
	vViewPosition = - mvPosition.xyz;
}`,kc=`#define MATCAP
uniform vec3 diffuse;
uniform float opacity;
uniform sampler2D matcap;
varying vec3 vViewPosition;
#include <common>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	vec3 viewDir = normalize( vViewPosition );
	vec3 x = normalize( vec3( viewDir.z, 0.0, - viewDir.x ) );
	vec3 y = cross( viewDir, x );
	vec2 uv = vec2( dot( x, normal ), dot( y, normal ) ) * 0.495 + 0.5;
	#ifdef USE_MATCAP
		vec4 matcapColor = texture2D( matcap, uv );
	#else
		vec4 matcapColor = vec4( vec3( mix( 0.2, 0.8, uv.y ) ), 1.0 );
	#endif
	vec3 outgoingLight = diffuseColor.rgb * matcapColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,zc=`#define NORMAL
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	vViewPosition = - mvPosition.xyz;
#endif
}`,Wc=`#define NORMAL
uniform float opacity;
#if defined( FLAT_SHADED ) || defined( USE_BUMPMAP ) || defined( USE_NORMALMAP_TANGENTSPACE )
	varying vec3 vViewPosition;
#endif
#include <packing>
#include <uv_pars_fragment>
#include <normal_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( 0.0, 0.0, 0.0, opacity );
	#include <clipping_planes_fragment>
	#include <logdepthbuf_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	gl_FragColor = vec4( packNormalToRGB( normal ), diffuseColor.a );
	#ifdef OPAQUE
		gl_FragColor.a = 1.0;
	#endif
}`,Xc=`#define PHONG
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <envmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <envmap_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,Yc=`#define PHONG
uniform vec3 diffuse;
uniform vec3 emissive;
uniform vec3 specular;
uniform float shininess;
uniform float opacity;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_phong_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <specularmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <specularmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_phong_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular + totalEmissiveRadiance;
	#include <envmap_fragment>
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,qc=`#define STANDARD
varying vec3 vViewPosition;
#ifdef USE_TRANSMISSION
	varying vec3 vWorldPosition;
#endif
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
#ifdef USE_TRANSMISSION
	vWorldPosition = worldPosition.xyz;
#endif
}`,Kc=`#define STANDARD
#ifdef PHYSICAL
	#define IOR
	#define USE_SPECULAR
#endif
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float roughness;
uniform float metalness;
uniform float opacity;
#ifdef IOR
	uniform float ior;
#endif
#ifdef USE_SPECULAR
	uniform float specularIntensity;
	uniform vec3 specularColor;
	#ifdef USE_SPECULAR_COLORMAP
		uniform sampler2D specularColorMap;
	#endif
	#ifdef USE_SPECULAR_INTENSITYMAP
		uniform sampler2D specularIntensityMap;
	#endif
#endif
#ifdef USE_CLEARCOAT
	uniform float clearcoat;
	uniform float clearcoatRoughness;
#endif
#ifdef USE_DISPERSION
	uniform float dispersion;
#endif
#ifdef USE_IRIDESCENCE
	uniform float iridescence;
	uniform float iridescenceIOR;
	uniform float iridescenceThicknessMinimum;
	uniform float iridescenceThicknessMaximum;
#endif
#ifdef USE_SHEEN
	uniform vec3 sheenColor;
	uniform float sheenRoughness;
	#ifdef USE_SHEEN_COLORMAP
		uniform sampler2D sheenColorMap;
	#endif
	#ifdef USE_SHEEN_ROUGHNESSMAP
		uniform sampler2D sheenRoughnessMap;
	#endif
#endif
#ifdef USE_ANISOTROPY
	uniform vec2 anisotropyVector;
	#ifdef USE_ANISOTROPYMAP
		uniform sampler2D anisotropyMap;
	#endif
#endif
varying vec3 vViewPosition;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <iridescence_fragment>
#include <cube_uv_reflection_fragment>
#include <envmap_common_pars_fragment>
#include <envmap_physical_pars_fragment>
#include <fog_pars_fragment>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_physical_pars_fragment>
#include <transmission_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <clearcoat_pars_fragment>
#include <iridescence_pars_fragment>
#include <roughnessmap_pars_fragment>
#include <metalnessmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <roughnessmap_fragment>
	#include <metalnessmap_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <clearcoat_normal_fragment_begin>
	#include <clearcoat_normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_physical_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 totalDiffuse = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
	vec3 totalSpecular = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
	#include <transmission_fragment>
	vec3 outgoingLight = totalDiffuse + totalSpecular + totalEmissiveRadiance;
	#ifdef USE_SHEEN
		float sheenEnergyComp = 1.0 - 0.157 * max3( material.sheenColor );
		outgoingLight = outgoingLight * sheenEnergyComp + sheenSpecularDirect + sheenSpecularIndirect;
	#endif
	#ifdef USE_CLEARCOAT
		float dotNVcc = saturate( dot( geometryClearcoatNormal, geometryViewDir ) );
		vec3 Fcc = F_Schlick( material.clearcoatF0, material.clearcoatF90, dotNVcc );
		outgoingLight = outgoingLight * ( 1.0 - material.clearcoat * Fcc ) + ( clearcoatSpecularDirect + clearcoatSpecularIndirect ) * material.clearcoat;
	#endif
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,$c=`#define TOON
varying vec3 vViewPosition;
#include <common>
#include <batching_pars_vertex>
#include <uv_pars_vertex>
#include <displacementmap_pars_vertex>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <normal_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <normal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <displacementmap_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	vViewPosition = - mvPosition.xyz;
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,Zc=`#define TOON
uniform vec3 diffuse;
uniform vec3 emissive;
uniform float opacity;
#include <common>
#include <packing>
#include <dithering_pars_fragment>
#include <color_pars_fragment>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <aomap_pars_fragment>
#include <lightmap_pars_fragment>
#include <emissivemap_pars_fragment>
#include <gradientmap_pars_fragment>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <normal_pars_fragment>
#include <lights_toon_pars_fragment>
#include <shadowmap_pars_fragment>
#include <bumpmap_pars_fragment>
#include <normalmap_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	ReflectedLight reflectedLight = ReflectedLight( vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ), vec3( 0.0 ) );
	vec3 totalEmissiveRadiance = emissive;
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <color_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	#include <normal_fragment_begin>
	#include <normal_fragment_maps>
	#include <emissivemap_fragment>
	#include <lights_toon_fragment>
	#include <lights_fragment_begin>
	#include <lights_fragment_maps>
	#include <lights_fragment_end>
	#include <aomap_fragment>
	vec3 outgoingLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + totalEmissiveRadiance;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
	#include <dithering_fragment>
}`,Qc=`uniform float size;
uniform float scale;
#include <common>
#include <color_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
#ifdef USE_POINTS_UV
	varying vec2 vUv;
	uniform mat3 uvTransform;
#endif
void main() {
	#ifdef USE_POINTS_UV
		vUv = ( uvTransform * vec3( uv, 1 ) ).xy;
	#endif
	#include <color_vertex>
	#include <morphinstance_vertex>
	#include <morphcolor_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <project_vertex>
	gl_PointSize = size;
	#ifdef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) gl_PointSize *= ( scale / - mvPosition.z );
	#endif
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <worldpos_vertex>
	#include <fog_vertex>
}`,Jc=`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <color_pars_fragment>
#include <map_particle_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_particle_fragment>
	#include <color_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
	#include <premultiplied_alpha_fragment>
}`,jc=`#include <common>
#include <batching_pars_vertex>
#include <fog_pars_vertex>
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <shadowmap_pars_vertex>
void main() {
	#include <batching_vertex>
	#include <beginnormal_vertex>
	#include <morphinstance_vertex>
	#include <morphnormal_vertex>
	#include <skinbase_vertex>
	#include <skinnormal_vertex>
	#include <defaultnormal_vertex>
	#include <begin_vertex>
	#include <morphtarget_vertex>
	#include <skinning_vertex>
	#include <project_vertex>
	#include <logdepthbuf_vertex>
	#include <worldpos_vertex>
	#include <shadowmap_vertex>
	#include <fog_vertex>
}`,el=`uniform vec3 color;
uniform float opacity;
#include <common>
#include <packing>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
void main() {
	#include <logdepthbuf_fragment>
	gl_FragColor = vec4( color, opacity * ( 1.0 - getShadowMask() ) );
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`,tl=`uniform float rotation;
uniform vec2 center;
#include <common>
#include <uv_pars_vertex>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
#include <clipping_planes_pars_vertex>
void main() {
	#include <uv_vertex>
	vec4 mvPosition = modelViewMatrix[ 3 ];
	vec2 scale = vec2( length( modelMatrix[ 0 ].xyz ), length( modelMatrix[ 1 ].xyz ) );
	#ifndef USE_SIZEATTENUATION
		bool isPerspective = isPerspectiveMatrix( projectionMatrix );
		if ( isPerspective ) scale *= - mvPosition.z;
	#endif
	vec2 alignedPosition = ( position.xy - ( center - vec2( 0.5 ) ) ) * scale;
	vec2 rotatedPosition;
	rotatedPosition.x = cos( rotation ) * alignedPosition.x - sin( rotation ) * alignedPosition.y;
	rotatedPosition.y = sin( rotation ) * alignedPosition.x + cos( rotation ) * alignedPosition.y;
	mvPosition.xy += rotatedPosition;
	gl_Position = projectionMatrix * mvPosition;
	#include <logdepthbuf_vertex>
	#include <clipping_planes_vertex>
	#include <fog_vertex>
}`,nl=`uniform vec3 diffuse;
uniform float opacity;
#include <common>
#include <uv_pars_fragment>
#include <map_pars_fragment>
#include <alphamap_pars_fragment>
#include <alphatest_pars_fragment>
#include <alphahash_pars_fragment>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <clipping_planes_pars_fragment>
void main() {
	vec4 diffuseColor = vec4( diffuse, opacity );
	#include <clipping_planes_fragment>
	vec3 outgoingLight = vec3( 0.0 );
	#include <logdepthbuf_fragment>
	#include <map_fragment>
	#include <alphamap_fragment>
	#include <alphatest_fragment>
	#include <alphahash_fragment>
	outgoingLight = diffuseColor.rgb;
	#include <opaque_fragment>
	#include <tonemapping_fragment>
	#include <colorspace_fragment>
	#include <fog_fragment>
}`,Pe={alphahash_fragment:Ao,alphahash_pars_fragment:Ro,alphamap_fragment:Co,alphamap_pars_fragment:bo,alphatest_fragment:Po,alphatest_pars_fragment:Lo,aomap_fragment:Uo,aomap_pars_fragment:Do,batching_pars_vertex:wo,batching_vertex:Io,begin_vertex:yo,beginnormal_vertex:No,bsdfs:Oo,iridescence_fragment:Fo,bumpmap_pars_fragment:Bo,clipping_planes_fragment:Go,clipping_planes_pars_fragment:Ho,clipping_planes_pars_vertex:Vo,clipping_planes_vertex:ko,color_fragment:zo,color_pars_fragment:Wo,color_pars_vertex:Xo,color_vertex:Yo,common:qo,cube_uv_reflection_fragment:Ko,defaultnormal_vertex:$o,displacementmap_pars_vertex:Zo,displacementmap_vertex:Qo,emissivemap_fragment:Jo,emissivemap_pars_fragment:jo,colorspace_fragment:es,colorspace_pars_fragment:ts,envmap_fragment:ns,envmap_common_pars_fragment:is,envmap_pars_fragment:rs,envmap_pars_vertex:as,envmap_physical_pars_fragment:_s,envmap_vertex:os,fog_vertex:ss,fog_pars_vertex:cs,fog_fragment:ls,fog_pars_fragment:fs,gradientmap_pars_fragment:ds,lightmap_pars_fragment:us,lights_lambert_fragment:ps,lights_lambert_pars_fragment:hs,lights_pars_begin:ms,lights_toon_fragment:gs,lights_toon_pars_fragment:vs,lights_phong_fragment:Es,lights_phong_pars_fragment:Ss,lights_physical_fragment:Ms,lights_physical_pars_fragment:Ts,lights_fragment_begin:xs,lights_fragment_maps:As,lights_fragment_end:Rs,logdepthbuf_fragment:Cs,logdepthbuf_pars_fragment:bs,logdepthbuf_pars_vertex:Ps,logdepthbuf_vertex:Ls,map_fragment:Us,map_pars_fragment:Ds,map_particle_fragment:ws,map_particle_pars_fragment:Is,metalnessmap_fragment:ys,metalnessmap_pars_fragment:Ns,morphinstance_vertex:Os,morphcolor_vertex:Fs,morphnormal_vertex:Bs,morphtarget_pars_vertex:Gs,morphtarget_vertex:Hs,normal_fragment_begin:Vs,normal_fragment_maps:ks,normal_pars_fragment:zs,normal_pars_vertex:Ws,normal_vertex:Xs,normalmap_pars_fragment:Ys,clearcoat_normal_fragment_begin:qs,clearcoat_normal_fragment_maps:Ks,clearcoat_pars_fragment:$s,iridescence_pars_fragment:Zs,opaque_fragment:Qs,packing:Js,premultiplied_alpha_fragment:js,project_vertex:ec,dithering_fragment:tc,dithering_pars_fragment:nc,roughnessmap_fragment:ic,roughnessmap_pars_fragment:rc,shadowmap_pars_fragment:ac,shadowmap_pars_vertex:oc,shadowmap_vertex:sc,shadowmask_pars_fragment:cc,skinbase_vertex:lc,skinning_pars_vertex:fc,skinning_vertex:dc,skinnormal_vertex:uc,specularmap_fragment:pc,specularmap_pars_fragment:hc,tonemapping_fragment:mc,tonemapping_pars_fragment:_c,transmission_fragment:gc,transmission_pars_fragment:vc,uv_pars_fragment:Ec,uv_pars_vertex:Sc,uv_vertex:Mc,worldpos_vertex:Tc,background_vert:xc,background_frag:Ac,backgroundCube_vert:Rc,backgroundCube_frag:Cc,cube_vert:bc,cube_frag:Pc,depth_vert:Lc,depth_frag:Uc,distanceRGBA_vert:Dc,distanceRGBA_frag:wc,equirect_vert:Ic,equirect_frag:yc,linedashed_vert:Nc,linedashed_frag:Oc,meshbasic_vert:Fc,meshbasic_frag:Bc,meshlambert_vert:Gc,meshlambert_frag:Hc,meshmatcap_vert:Vc,meshmatcap_frag:kc,meshnormal_vert:zc,meshnormal_frag:Wc,meshphong_vert:Xc,meshphong_frag:Yc,meshphysical_vert:qc,meshphysical_frag:Kc,meshtoon_vert:$c,meshtoon_frag:Zc,points_vert:Qc,points_frag:Jc,shadow_vert:jc,shadow_frag:el,sprite_vert:tl,sprite_frag:nl},ee={common:{diffuse:{value:new Xe(16777215)},opacity:{value:1},map:{value:null},mapTransform:{value:new Be},alphaMap:{value:null},alphaMapTransform:{value:new Be},alphaTest:{value:0}},specularmap:{specularMap:{value:null},specularMapTransform:{value:new Be}},envmap:{envMap:{value:null},envMapRotation:{value:new Be},flipEnvMap:{value:-1},reflectivity:{value:1},ior:{value:1.5},refractionRatio:{value:.98}},aomap:{aoMap:{value:null},aoMapIntensity:{value:1},aoMapTransform:{value:new Be}},lightmap:{lightMap:{value:null},lightMapIntensity:{value:1},lightMapTransform:{value:new Be}},bumpmap:{bumpMap:{value:null},bumpMapTransform:{value:new Be},bumpScale:{value:1}},normalmap:{normalMap:{value:null},normalMapTransform:{value:new Be},normalScale:{value:new nt(1,1)}},displacementmap:{displacementMap:{value:null},displacementMapTransform:{value:new Be},displacementScale:{value:1},displacementBias:{value:0}},emissivemap:{emissiveMap:{value:null},emissiveMapTransform:{value:new Be}},metalnessmap:{metalnessMap:{value:null},metalnessMapTransform:{value:new Be}},roughnessmap:{roughnessMap:{value:null},roughnessMapTransform:{value:new Be}},gradientmap:{gradientMap:{value:null}},fog:{fogDensity:{value:25e-5},fogNear:{value:1},fogFar:{value:2e3},fogColor:{value:new Xe(16777215)}},lights:{ambientLightColor:{value:[]},lightProbe:{value:[]},directionalLights:{value:[],properties:{direction:{},color:{}}},directionalLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},directionalShadowMap:{value:[]},directionalShadowMatrix:{value:[]},spotLights:{value:[],properties:{color:{},position:{},direction:{},distance:{},coneCos:{},penumbraCos:{},decay:{}}},spotLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{}}},spotLightMap:{value:[]},spotShadowMap:{value:[]},spotLightMatrix:{value:[]},pointLights:{value:[],properties:{color:{},position:{},decay:{},distance:{}}},pointLightShadows:{value:[],properties:{shadowIntensity:1,shadowBias:{},shadowNormalBias:{},shadowRadius:{},shadowMapSize:{},shadowCameraNear:{},shadowCameraFar:{}}},pointShadowMap:{value:[]},pointShadowMatrix:{value:[]},hemisphereLights:{value:[],properties:{direction:{},skyColor:{},groundColor:{}}},rectAreaLights:{value:[],properties:{color:{},position:{},width:{},height:{}}},ltc_1:{value:null},ltc_2:{value:null}},points:{diffuse:{value:new Xe(16777215)},opacity:{value:1},size:{value:1},scale:{value:1},map:{value:null},alphaMap:{value:null},alphaMapTransform:{value:new Be},alphaTest:{value:0},uvTransform:{value:new Be}},sprite:{diffuse:{value:new Xe(16777215)},opacity:{value:1},center:{value:new nt(.5,.5)},rotation:{value:0},map:{value:null},mapTransform:{value:new Be},alphaMap:{value:null},alphaMapTransform:{value:new Be},alphaTest:{value:0}}},St={basic:{uniforms:lt([ee.common,ee.specularmap,ee.envmap,ee.aomap,ee.lightmap,ee.fog]),vertexShader:Pe.meshbasic_vert,fragmentShader:Pe.meshbasic_frag},lambert:{uniforms:lt([ee.common,ee.specularmap,ee.envmap,ee.aomap,ee.lightmap,ee.emissivemap,ee.bumpmap,ee.normalmap,ee.displacementmap,ee.fog,ee.lights,{emissive:{value:new Xe(0)}}]),vertexShader:Pe.meshlambert_vert,fragmentShader:Pe.meshlambert_frag},phong:{uniforms:lt([ee.common,ee.specularmap,ee.envmap,ee.aomap,ee.lightmap,ee.emissivemap,ee.bumpmap,ee.normalmap,ee.displacementmap,ee.fog,ee.lights,{emissive:{value:new Xe(0)},specular:{value:new Xe(1118481)},shininess:{value:30}}]),vertexShader:Pe.meshphong_vert,fragmentShader:Pe.meshphong_frag},standard:{uniforms:lt([ee.common,ee.envmap,ee.aomap,ee.lightmap,ee.emissivemap,ee.bumpmap,ee.normalmap,ee.displacementmap,ee.roughnessmap,ee.metalnessmap,ee.fog,ee.lights,{emissive:{value:new Xe(0)},roughness:{value:1},metalness:{value:0},envMapIntensity:{value:1}}]),vertexShader:Pe.meshphysical_vert,fragmentShader:Pe.meshphysical_frag},toon:{uniforms:lt([ee.common,ee.aomap,ee.lightmap,ee.emissivemap,ee.bumpmap,ee.normalmap,ee.displacementmap,ee.gradientmap,ee.fog,ee.lights,{emissive:{value:new Xe(0)}}]),vertexShader:Pe.meshtoon_vert,fragmentShader:Pe.meshtoon_frag},matcap:{uniforms:lt([ee.common,ee.bumpmap,ee.normalmap,ee.displacementmap,ee.fog,{matcap:{value:null}}]),vertexShader:Pe.meshmatcap_vert,fragmentShader:Pe.meshmatcap_frag},points:{uniforms:lt([ee.points,ee.fog]),vertexShader:Pe.points_vert,fragmentShader:Pe.points_frag},dashed:{uniforms:lt([ee.common,ee.fog,{scale:{value:1},dashSize:{value:1},totalSize:{value:2}}]),vertexShader:Pe.linedashed_vert,fragmentShader:Pe.linedashed_frag},depth:{uniforms:lt([ee.common,ee.displacementmap]),vertexShader:Pe.depth_vert,fragmentShader:Pe.depth_frag},normal:{uniforms:lt([ee.common,ee.bumpmap,ee.normalmap,ee.displacementmap,{opacity:{value:1}}]),vertexShader:Pe.meshnormal_vert,fragmentShader:Pe.meshnormal_frag},sprite:{uniforms:lt([ee.sprite,ee.fog]),vertexShader:Pe.sprite_vert,fragmentShader:Pe.sprite_frag},background:{uniforms:{uvTransform:{value:new Be},t2D:{value:null},backgroundIntensity:{value:1}},vertexShader:Pe.background_vert,fragmentShader:Pe.background_frag},backgroundCube:{uniforms:{envMap:{value:null},flipEnvMap:{value:-1},backgroundBlurriness:{value:0},backgroundIntensity:{value:1},backgroundRotation:{value:new Be}},vertexShader:Pe.backgroundCube_vert,fragmentShader:Pe.backgroundCube_frag},cube:{uniforms:{tCube:{value:null},tFlip:{value:-1},opacity:{value:1}},vertexShader:Pe.cube_vert,fragmentShader:Pe.cube_frag},equirect:{uniforms:{tEquirect:{value:null}},vertexShader:Pe.equirect_vert,fragmentShader:Pe.equirect_frag},distanceRGBA:{uniforms:lt([ee.common,ee.displacementmap,{referencePosition:{value:new ke},nearDistance:{value:1},farDistance:{value:1e3}}]),vertexShader:Pe.distanceRGBA_vert,fragmentShader:Pe.distanceRGBA_frag},shadow:{uniforms:lt([ee.lights,ee.fog,{color:{value:new Xe(0)},opacity:{value:1}}]),vertexShader:Pe.shadow_vert,fragmentShader:Pe.shadow_frag}};St.physical={uniforms:lt([St.standard.uniforms,{clearcoat:{value:0},clearcoatMap:{value:null},clearcoatMapTransform:{value:new Be},clearcoatNormalMap:{value:null},clearcoatNormalMapTransform:{value:new Be},clearcoatNormalScale:{value:new nt(1,1)},clearcoatRoughness:{value:0},clearcoatRoughnessMap:{value:null},clearcoatRoughnessMapTransform:{value:new Be},dispersion:{value:0},iridescence:{value:0},iridescenceMap:{value:null},iridescenceMapTransform:{value:new Be},iridescenceIOR:{value:1.3},iridescenceThicknessMinimum:{value:100},iridescenceThicknessMaximum:{value:400},iridescenceThicknessMap:{value:null},iridescenceThicknessMapTransform:{value:new Be},sheen:{value:0},sheenColor:{value:new Xe(0)},sheenColorMap:{value:null},sheenColorMapTransform:{value:new Be},sheenRoughness:{value:1},sheenRoughnessMap:{value:null},sheenRoughnessMapTransform:{value:new Be},transmission:{value:0},transmissionMap:{value:null},transmissionMapTransform:{value:new Be},transmissionSamplerSize:{value:new nt},transmissionSamplerMap:{value:null},thickness:{value:0},thicknessMap:{value:null},thicknessMapTransform:{value:new Be},attenuationDistance:{value:0},attenuationColor:{value:new Xe(0)},specularColor:{value:new Xe(1,1,1)},specularColorMap:{value:null},specularColorMapTransform:{value:new Be},specularIntensity:{value:1},specularIntensityMap:{value:null},specularIntensityMapTransform:{value:new Be},anisotropyVector:{value:new nt},anisotropyMap:{value:null},anisotropyMapTransform:{value:new Be}}]),vertexShader:Pe.meshphysical_vert,fragmentShader:Pe.meshphysical_frag};const un={r:0,b:0,g:0},bt=new Ur,il=new kt;function rl(e,n,t,i,s,a,h){const f=new Xe(0);let P=a===!0?0:1,v,D,T=null,m=0,_=null;function U(A){let g=A.isScene===!0?A.background:null;return g&&g.isTexture&&(g=(A.backgroundBlurriness>0?t:n).get(g)),g}function b(A){let g=!1;const w=U(A);w===null?r(f,P):w&&w.isColor&&(r(w,1),g=!0);const S=e.xr.getEnvironmentBlendMode();S==="additive"?i.buffers.color.setClear(0,0,0,1,h):S==="alpha-blend"&&i.buffers.color.setClear(0,0,0,0,h),(e.autoClear||g)&&(i.buffers.depth.setTest(!0),i.buffers.depth.setMask(!0),i.buffers.color.setMask(!0),e.clear(e.autoClearColor,e.autoClearDepth,e.autoClearStencil))}function l(A,g){const w=U(g);w&&(w.isCubeTexture||w.mapping===xn)?(D===void 0&&(D=new _t(new Mn(1,1,1),new yt({name:"BackgroundCubeMaterial",uniforms:Oi(St.backgroundCube.uniforms),vertexShader:St.backgroundCube.vertexShader,fragmentShader:St.backgroundCube.fragmentShader,side:gt,depthTest:!1,depthWrite:!1,fog:!1})),D.geometry.deleteAttribute("normal"),D.geometry.deleteAttribute("uv"),D.onBeforeRender=function(S,R,N){this.matrixWorld.copyPosition(N.matrixWorld)},Object.defineProperty(D.material,"envMap",{get:function(){return this.uniforms.envMap.value}}),s.update(D)),bt.copy(g.backgroundRotation),bt.x*=-1,bt.y*=-1,bt.z*=-1,w.isCubeTexture&&w.isRenderTargetTexture===!1&&(bt.y*=-1,bt.z*=-1),D.material.uniforms.envMap.value=w,D.material.uniforms.flipEnvMap.value=w.isCubeTexture&&w.isRenderTargetTexture===!1?-1:1,D.material.uniforms.backgroundBlurriness.value=g.backgroundBlurriness,D.material.uniforms.backgroundIntensity.value=g.backgroundIntensity,D.material.uniforms.backgroundRotation.value.setFromMatrix4(il.makeRotationFromEuler(bt)),D.material.toneMapped=tt.getTransfer(w.colorSpace)!==qe,(T!==w||m!==w.version||_!==e.toneMapping)&&(D.material.needsUpdate=!0,T=w,m=w.version,_=e.toneMapping),D.layers.enableAll(),A.unshift(D,D.geometry,D.material,0,0,null)):w&&w.isTexture&&(v===void 0&&(v=new _t(new xr(2,2),new yt({name:"BackgroundMaterial",uniforms:Oi(St.background.uniforms),vertexShader:St.background.vertexShader,fragmentShader:St.background.fragmentShader,side:tn,depthTest:!1,depthWrite:!1,fog:!1})),v.geometry.deleteAttribute("normal"),Object.defineProperty(v.material,"map",{get:function(){return this.uniforms.t2D.value}}),s.update(v)),v.material.uniforms.t2D.value=w,v.material.uniforms.backgroundIntensity.value=g.backgroundIntensity,v.material.toneMapped=tt.getTransfer(w.colorSpace)!==qe,w.matrixAutoUpdate===!0&&w.updateMatrix(),v.material.uniforms.uvTransform.value.copy(w.matrix),(T!==w||m!==w.version||_!==e.toneMapping)&&(v.material.needsUpdate=!0,T=w,m=w.version,_=e.toneMapping),v.layers.enableAll(),A.unshift(v,v.geometry,v.material,0,0,null))}function r(A,g){A.getRGB(un,Lr(e)),i.buffers.color.setClear(un.r,un.g,un.b,g,h)}function y(){D!==void 0&&(D.geometry.dispose(),D.material.dispose()),v!==void 0&&(v.geometry.dispose(),v.material.dispose())}return{getClearColor:function(){return f},setClearColor:function(A,g=1){f.set(A),P=g,r(f,P)},getClearAlpha:function(){return P},setClearAlpha:function(A){P=A,r(f,P)},render:b,addToRenderList:l,dispose:y}}function al(e,n){const t=e.getParameter(e.MAX_VERTEX_ATTRIBS),i={},s=m(null);let a=s,h=!1;function f(d,M,H,G,z){let Z=!1;const W=T(G,H,M);a!==W&&(a=W,v(a.object)),Z=_(d,G,H,z),Z&&U(d,G,H,z),z!==null&&n.update(z,e.ELEMENT_ARRAY_BUFFER),(Z||h)&&(h=!1,g(d,M,H,G),z!==null&&e.bindBuffer(e.ELEMENT_ARRAY_BUFFER,n.get(z).buffer))}function P(){return e.createVertexArray()}function v(d){return e.bindVertexArray(d)}function D(d){return e.deleteVertexArray(d)}function T(d,M,H){const G=H.wireframe===!0;let z=i[d.id];z===void 0&&(z={},i[d.id]=z);let Z=z[M.id];Z===void 0&&(Z={},z[M.id]=Z);let W=Z[G];return W===void 0&&(W=m(P()),Z[G]=W),W}function m(d){const M=[],H=[],G=[];for(let z=0;z<t;z++)M[z]=0,H[z]=0,G[z]=0;return{geometry:null,program:null,wireframe:!1,newAttributes:M,enabledAttributes:H,attributeDivisors:G,object:d,attributes:{},index:null}}function _(d,M,H,G){const z=a.attributes,Z=M.attributes;let W=0;const j=H.getAttributes();for(const V in j)if(j[V].location>=0){const Se=z[V];let Le=Z[V];if(Le===void 0&&(V==="instanceMatrix"&&d.instanceMatrix&&(Le=d.instanceMatrix),V==="instanceColor"&&d.instanceColor&&(Le=d.instanceColor)),Se===void 0||Se.attribute!==Le||Le&&Se.data!==Le.data)return!0;W++}return a.attributesNum!==W||a.index!==G}function U(d,M,H,G){const z={},Z=M.attributes;let W=0;const j=H.getAttributes();for(const V in j)if(j[V].location>=0){let Se=Z[V];Se===void 0&&(V==="instanceMatrix"&&d.instanceMatrix&&(Se=d.instanceMatrix),V==="instanceColor"&&d.instanceColor&&(Se=d.instanceColor));const Le={};Le.attribute=Se,Se&&Se.data&&(Le.data=Se.data),z[V]=Le,W++}a.attributes=z,a.attributesNum=W,a.index=G}function b(){const d=a.newAttributes;for(let M=0,H=d.length;M<H;M++)d[M]=0}function l(d){r(d,0)}function r(d,M){const H=a.newAttributes,G=a.enabledAttributes,z=a.attributeDivisors;H[d]=1,G[d]===0&&(e.enableVertexAttribArray(d),G[d]=1),z[d]!==M&&(e.vertexAttribDivisor(d,M),z[d]=M)}function y(){const d=a.newAttributes,M=a.enabledAttributes;for(let H=0,G=M.length;H<G;H++)M[H]!==d[H]&&(e.disableVertexAttribArray(H),M[H]=0)}function A(d,M,H,G,z,Z,W){W===!0?e.vertexAttribIPointer(d,M,H,z,Z):e.vertexAttribPointer(d,M,H,G,z,Z)}function g(d,M,H,G){b();const z=G.attributes,Z=H.getAttributes(),W=M.defaultAttributeValues;for(const j in Z){const V=Z[j];if(V.location>=0){let pe=z[j];if(pe===void 0&&(j==="instanceMatrix"&&d.instanceMatrix&&(pe=d.instanceMatrix),j==="instanceColor"&&d.instanceColor&&(pe=d.instanceColor)),pe!==void 0){const Se=pe.normalized,Le=pe.itemSize,Ge=n.get(pe);if(Ge===void 0)continue;const Ze=Ge.buffer,X=Ge.type,J=Ge.bytesPerElement,ue=X===e.INT||X===e.UNSIGNED_INT||pe.gpuType===Ar;if(pe.isInterleavedBufferAttribute){const ie=pe.data,Me=ie.stride,Re=pe.offset;if(ie.isInstancedInterleavedBuffer){for(let Ue=0;Ue<V.locationSize;Ue++)r(V.location+Ue,ie.meshPerAttribute);d.isInstancedMesh!==!0&&G._maxInstanceCount===void 0&&(G._maxInstanceCount=ie.meshPerAttribute*ie.count)}else for(let Ue=0;Ue<V.locationSize;Ue++)l(V.location+Ue);e.bindBuffer(e.ARRAY_BUFFER,Ze);for(let Ue=0;Ue<V.locationSize;Ue++)A(V.location+Ue,Le/V.locationSize,X,Se,Me*J,(Re+Le/V.locationSize*Ue)*J,ue)}else{if(pe.isInstancedBufferAttribute){for(let ie=0;ie<V.locationSize;ie++)r(V.location+ie,pe.meshPerAttribute);d.isInstancedMesh!==!0&&G._maxInstanceCount===void 0&&(G._maxInstanceCount=pe.meshPerAttribute*pe.count)}else for(let ie=0;ie<V.locationSize;ie++)l(V.location+ie);e.bindBuffer(e.ARRAY_BUFFER,Ze);for(let ie=0;ie<V.locationSize;ie++)A(V.location+ie,Le/V.locationSize,X,Se,Le*J,Le/V.locationSize*ie*J,ue)}}else if(W!==void 0){const Se=W[j];if(Se!==void 0)switch(Se.length){case 2:e.vertexAttrib2fv(V.location,Se);break;case 3:e.vertexAttrib3fv(V.location,Se);break;case 4:e.vertexAttrib4fv(V.location,Se);break;default:e.vertexAttrib1fv(V.location,Se)}}}}y()}function w(){N();for(const d in i){const M=i[d];for(const H in M){const G=M[H];for(const z in G)D(G[z].object),delete G[z];delete M[H]}delete i[d]}}function S(d){if(i[d.id]===void 0)return;const M=i[d.id];for(const H in M){const G=M[H];for(const z in G)D(G[z].object),delete G[z];delete M[H]}delete i[d.id]}function R(d){for(const M in i){const H=i[M];if(H[d.id]===void 0)continue;const G=H[d.id];for(const z in G)D(G[z].object),delete G[z];delete H[d.id]}}function N(){p(),h=!0,a!==s&&(a=s,v(a.object))}function p(){s.geometry=null,s.program=null,s.wireframe=!1}return{setup:f,reset:N,resetDefaultState:p,dispose:w,releaseStatesOfGeometry:S,releaseStatesOfProgram:R,initAttributes:b,enableAttribute:l,disableUnusedAttributes:y}}function ol(e,n,t){let i;function s(v){i=v}function a(v,D){e.drawArrays(i,v,D),t.update(D,i,1)}function h(v,D,T){T!==0&&(e.drawArraysInstanced(i,v,D,T),t.update(D,i,T))}function f(v,D,T){if(T===0)return;n.get("WEBGL_multi_draw").multiDrawArraysWEBGL(i,v,0,D,0,T);let _=0;for(let U=0;U<T;U++)_+=D[U];t.update(_,i,1)}function P(v,D,T,m){if(T===0)return;const _=n.get("WEBGL_multi_draw");if(_===null)for(let U=0;U<v.length;U++)h(v[U],D[U],m[U]);else{_.multiDrawArraysInstancedWEBGL(i,v,0,D,0,m,0,T);let U=0;for(let b=0;b<T;b++)U+=D[b]*m[b];t.update(U,i,1)}}this.setMode=s,this.render=a,this.renderInstances=h,this.renderMultiDraw=f,this.renderMultiDrawInstances=P}function sl(e,n,t,i){let s;function a(){if(s!==void 0)return s;if(n.has("EXT_texture_filter_anisotropic")===!0){const R=n.get("EXT_texture_filter_anisotropic");s=e.getParameter(R.MAX_TEXTURE_MAX_ANISOTROPY_EXT)}else s=0;return s}function h(R){return!(R!==xt&&i.convert(R)!==e.getParameter(e.IMPLEMENTATION_COLOR_READ_FORMAT))}function f(R){const N=R===Tn&&(n.has("EXT_color_buffer_half_float")||n.has("EXT_color_buffer_float"));return!(R!==It&&i.convert(R)!==e.getParameter(e.IMPLEMENTATION_COLOR_READ_TYPE)&&R!==Dt&&!N)}function P(R){if(R==="highp"){if(e.getShaderPrecisionFormat(e.VERTEX_SHADER,e.HIGH_FLOAT).precision>0&&e.getShaderPrecisionFormat(e.FRAGMENT_SHADER,e.HIGH_FLOAT).precision>0)return"highp";R="mediump"}return R==="mediump"&&e.getShaderPrecisionFormat(e.VERTEX_SHADER,e.MEDIUM_FLOAT).precision>0&&e.getShaderPrecisionFormat(e.FRAGMENT_SHADER,e.MEDIUM_FLOAT).precision>0?"mediump":"lowp"}let v=t.precision!==void 0?t.precision:"highp";const D=P(v);D!==v&&(console.warn("THREE.WebGLRenderer:",v,"not supported, using",D,"instead."),v=D);const T=t.logarithmicDepthBuffer===!0,m=t.reverseDepthBuffer===!0&&n.has("EXT_clip_control"),_=e.getParameter(e.MAX_TEXTURE_IMAGE_UNITS),U=e.getParameter(e.MAX_VERTEX_TEXTURE_IMAGE_UNITS),b=e.getParameter(e.MAX_TEXTURE_SIZE),l=e.getParameter(e.MAX_CUBE_MAP_TEXTURE_SIZE),r=e.getParameter(e.MAX_VERTEX_ATTRIBS),y=e.getParameter(e.MAX_VERTEX_UNIFORM_VECTORS),A=e.getParameter(e.MAX_VARYING_VECTORS),g=e.getParameter(e.MAX_FRAGMENT_UNIFORM_VECTORS),w=U>0,S=e.getParameter(e.MAX_SAMPLES);return{isWebGL2:!0,getMaxAnisotropy:a,getMaxPrecision:P,textureFormatReadable:h,textureTypeReadable:f,precision:v,logarithmicDepthBuffer:T,reverseDepthBuffer:m,maxTextures:_,maxVertexTextures:U,maxTextureSize:b,maxCubemapSize:l,maxAttributes:r,maxVertexUniforms:y,maxVaryings:A,maxFragmentUniforms:g,vertexTextures:w,maxSamples:S}}function cl(e){const n=this;let t=null,i=0,s=!1,a=!1;const h=new ba,f=new Be,P={value:null,needsUpdate:!1};this.uniform=P,this.numPlanes=0,this.numIntersection=0,this.init=function(T,m){const _=T.length!==0||m||i!==0||s;return s=m,i=T.length,_},this.beginShadows=function(){a=!0,D(null)},this.endShadows=function(){a=!1},this.setGlobalState=function(T,m){t=D(T,m,0)},this.setState=function(T,m,_){const U=T.clippingPlanes,b=T.clipIntersection,l=T.clipShadows,r=e.get(T);if(!s||U===null||U.length===0||a&&!l)a?D(null):v();else{const y=a?0:i,A=y*4;let g=r.clippingState||null;P.value=g,g=D(U,m,A,_);for(let w=0;w!==A;++w)g[w]=t[w];r.clippingState=g,this.numIntersection=b?this.numPlanes:0,this.numPlanes+=y}};function v(){P.value!==t&&(P.value=t,P.needsUpdate=i>0),n.numPlanes=i,n.numIntersection=0}function D(T,m,_,U){const b=T!==null?T.length:0;let l=null;if(b!==0){if(l=P.value,U!==!0||l===null){const r=_+b*4,y=m.matrixWorldInverse;f.getNormalMatrix(y),(l===null||l.length<r)&&(l=new Float32Array(r));for(let A=0,g=_;A!==b;++A,g+=4)h.copy(T[A]).applyMatrix4(y,f),h.normal.toArray(l,g),l[g+3]=h.constant}P.value=l,P.needsUpdate=!0}return n.numPlanes=b,n.numIntersection=0,l}}function ll(e){let n=new WeakMap;function t(h,f){return f===qn?h.mapping=an:f===Kn&&(h.mapping=Wt),h}function i(h){if(h&&h.isTexture){const f=h.mapping;if(f===qn||f===Kn)if(n.has(h)){const P=n.get(h).texture;return t(P,h.mapping)}else{const P=h.image;if(P&&P.height>0){const v=new Wa(P.height);return v.fromEquirectangularTexture(e,h),n.set(h,v),h.addEventListener("dispose",s),t(v.texture,h.mapping)}else return null}}return h}function s(h){const f=h.target;f.removeEventListener("dispose",s);const P=n.get(f);P!==void 0&&(n.delete(f),P.dispose())}function a(){n=new WeakMap}return{get:i,dispose:a}}const Ht=4,ki=[.125,.215,.35,.446,.526,.582],Ut=20,In=new wr,zi=new Xe;let yn=null,Nn=0,On=0,Fn=!1;const Lt=(1+Math.sqrt(5))/2,Ot=1/Lt,Wi=[new ke(-Lt,Ot,0),new ke(Lt,Ot,0),new ke(-Ot,0,Lt),new ke(Ot,0,Lt),new ke(0,Lt,-Ot),new ke(0,Lt,Ot),new ke(-1,1,-1),new ke(1,1,-1),new ke(-1,1,1),new ke(1,1,1)];class Xi{constructor(n){this._renderer=n,this._pingPongRenderTarget=null,this._lodMax=0,this._cubeSize=0,this._lodPlanes=[],this._sizeLods=[],this._sigmas=[],this._blurMaterial=null,this._cubemapMaterial=null,this._equirectMaterial=null,this._compileMaterial(this._blurMaterial)}fromScene(n,t=0,i=.1,s=100){yn=this._renderer.getRenderTarget(),Nn=this._renderer.getActiveCubeFace(),On=this._renderer.getActiveMipmapLevel(),Fn=this._renderer.xr.enabled,this._renderer.xr.enabled=!1,this._setSize(256);const a=this._allocateTargets();return a.depthBuffer=!0,this._sceneToCubeUV(n,i,s,a),t>0&&this._blur(a,0,0,t),this._applyPMREM(a),this._cleanup(a),a}fromEquirectangular(n,t=null){return this._fromTexture(n,t)}fromCubemap(n,t=null){return this._fromTexture(n,t)}compileCubemapShader(){this._cubemapMaterial===null&&(this._cubemapMaterial=Ki(),this._compileMaterial(this._cubemapMaterial))}compileEquirectangularShader(){this._equirectMaterial===null&&(this._equirectMaterial=qi(),this._compileMaterial(this._equirectMaterial))}dispose(){this._dispose(),this._cubemapMaterial!==null&&this._cubemapMaterial.dispose(),this._equirectMaterial!==null&&this._equirectMaterial.dispose()}_setSize(n){this._lodMax=Math.floor(Math.log2(n)),this._cubeSize=Math.pow(2,this._lodMax)}_dispose(){this._blurMaterial!==null&&this._blurMaterial.dispose(),this._pingPongRenderTarget!==null&&this._pingPongRenderTarget.dispose();for(let n=0;n<this._lodPlanes.length;n++)this._lodPlanes[n].dispose()}_cleanup(n){this._renderer.setRenderTarget(yn,Nn,On),this._renderer.xr.enabled=Fn,n.scissorTest=!1,pn(n,0,0,n.width,n.height)}_fromTexture(n,t){n.mapping===an||n.mapping===Wt?this._setSize(n.image.length===0?16:n.image[0].width||n.image[0].image.width):this._setSize(n.image.width/4),yn=this._renderer.getRenderTarget(),Nn=this._renderer.getActiveCubeFace(),On=this._renderer.getActiveMipmapLevel(),Fn=this._renderer.xr.enabled,this._renderer.xr.enabled=!1;const i=t||this._allocateTargets();return this._textureToCubeUV(n,i),this._applyPMREM(i),this._cleanup(i),i}_allocateTargets(){const n=3*Math.max(this._cubeSize,112),t=4*this._cubeSize,i={magFilter:Gt,minFilter:Gt,generateMipmaps:!1,type:Tn,format:xt,colorSpace:on,depthBuffer:!1},s=Yi(n,t,i);if(this._pingPongRenderTarget===null||this._pingPongRenderTarget.width!==n||this._pingPongRenderTarget.height!==t){this._pingPongRenderTarget!==null&&this._dispose(),this._pingPongRenderTarget=Yi(n,t,i);const{_lodMax:a}=this;({sizeLods:this._sizeLods,lodPlanes:this._lodPlanes,sigmas:this._sigmas}=fl(a)),this._blurMaterial=dl(a,n,t)}return s}_compileMaterial(n){const t=new _t(this._lodPlanes[0],n);this._renderer.compile(t,In)}_sceneToCubeUV(n,t,i,s){const f=new en(90,1,t,i),P=[1,-1,1,1,1,1],v=[1,1,1,-1,-1,-1],D=this._renderer,T=D.autoClear,m=D.toneMapping;D.getClearColor(zi),D.toneMapping=At,D.autoClear=!1;const _=new $n({name:"PMREM.Background",side:gt,depthWrite:!1,depthTest:!1}),U=new _t(new Mn,_);let b=!1;const l=n.background;l?l.isColor&&(_.color.copy(l),n.background=null,b=!0):(_.color.copy(zi),b=!0);for(let r=0;r<6;r++){const y=r%3;y===0?(f.up.set(0,P[r],0),f.lookAt(v[r],0,0)):y===1?(f.up.set(0,0,P[r]),f.lookAt(0,v[r],0)):(f.up.set(0,P[r],0),f.lookAt(0,0,v[r]));const A=this._cubeSize;pn(s,y*A,r>2?A:0,A,A),D.setRenderTarget(s),b&&D.render(U,f),D.render(n,f)}U.geometry.dispose(),U.material.dispose(),D.toneMapping=m,D.autoClear=T,n.background=l}_textureToCubeUV(n,t){const i=this._renderer,s=n.mapping===an||n.mapping===Wt;s?(this._cubemapMaterial===null&&(this._cubemapMaterial=Ki()),this._cubemapMaterial.uniforms.flipEnvMap.value=n.isRenderTargetTexture===!1?-1:1):this._equirectMaterial===null&&(this._equirectMaterial=qi());const a=s?this._cubemapMaterial:this._equirectMaterial,h=new _t(this._lodPlanes[0],a),f=a.uniforms;f.envMap.value=n;const P=this._cubeSize;pn(t,0,0,3*P,2*P),i.setRenderTarget(t),i.render(h,In)}_applyPMREM(n){const t=this._renderer,i=t.autoClear;t.autoClear=!1;const s=this._lodPlanes.length;for(let a=1;a<s;a++){const h=Math.sqrt(this._sigmas[a]*this._sigmas[a]-this._sigmas[a-1]*this._sigmas[a-1]),f=Wi[(s-a-1)%Wi.length];this._blur(n,a-1,a,h,f)}t.autoClear=i}_blur(n,t,i,s,a){const h=this._pingPongRenderTarget;this._halfBlur(n,h,t,i,s,"latitudinal",a),this._halfBlur(h,n,i,i,s,"longitudinal",a)}_halfBlur(n,t,i,s,a,h,f){const P=this._renderer,v=this._blurMaterial;h!=="latitudinal"&&h!=="longitudinal"&&console.error("blur direction must be either latitudinal or longitudinal!");const D=3,T=new _t(this._lodPlanes[s],v),m=v.uniforms,_=this._sizeLods[i]-1,U=isFinite(a)?Math.PI/(2*_):2*Math.PI/(2*Ut-1),b=a/U,l=isFinite(a)?1+Math.floor(D*b):Ut;l>Ut&&console.warn(`sigmaRadians, ${a}, is too large and will clip, as it requested ${l} samples when the maximum is set to ${Ut}`);const r=[];let y=0;for(let R=0;R<Ut;++R){const N=R/b,p=Math.exp(-N*N/2);r.push(p),R===0?y+=p:R<l&&(y+=2*p)}for(let R=0;R<r.length;R++)r[R]=r[R]/y;m.envMap.value=n.texture,m.samples.value=l,m.weights.value=r,m.latitudinal.value=h==="latitudinal",f&&(m.poleAxis.value=f);const{_lodMax:A}=this;m.dTheta.value=U,m.mipInt.value=A-i;const g=this._sizeLods[s],w=3*g*(s>A-Ht?s-A+Ht:0),S=4*(this._cubeSize-g);pn(t,w,S,3*g,2*g),P.setRenderTarget(t),P.render(T,In)}}function fl(e){const n=[],t=[],i=[];let s=e;const a=e-Ht+1+ki.length;for(let h=0;h<a;h++){const f=Math.pow(2,s);t.push(f);let P=1/f;h>e-Ht?P=ki[h-e+Ht-1]:h===0&&(P=0),i.push(P);const v=1/(f-2),D=-v,T=1+v,m=[D,D,T,D,T,T,D,D,T,T,D,T],_=6,U=6,b=3,l=2,r=1,y=new Float32Array(b*U*_),A=new Float32Array(l*U*_),g=new Float32Array(r*U*_);for(let S=0;S<_;S++){const R=S%3*2/3-1,N=S>2?0:-1,p=[R,N,0,R+2/3,N,0,R+2/3,N+1,0,R,N,0,R+2/3,N+1,0,R,N+1,0];y.set(p,b*U*S),A.set(m,l*U*S);const d=[S,S,S,S,S,S];g.set(d,r*U*S)}const w=new vr;w.setAttribute("position",new mn(y,b)),w.setAttribute("uv",new mn(A,l)),w.setAttribute("faceIndex",new mn(g,r)),n.push(w),s>Ht&&s--}return{lodPlanes:n,sizeLods:t,sigmas:i}}function Yi(e,n,t){const i=new zt(e,n,t);return i.texture.mapping=xn,i.texture.name="PMREM.cubeUv",i.scissorTest=!0,i}function pn(e,n,t,i,s){e.viewport.set(n,t,i,s),e.scissor.set(n,t,i,s)}function dl(e,n,t){const i=new Float32Array(Ut),s=new ke(0,1,0);return new yt({name:"SphericalGaussianBlur",defines:{n:Ut,CUBEUV_TEXEL_WIDTH:1/n,CUBEUV_TEXEL_HEIGHT:1/t,CUBEUV_MAX_MIP:`${e}.0`},uniforms:{envMap:{value:null},samples:{value:1},weights:{value:i},latitudinal:{value:!1},dTheta:{value:0},mipInt:{value:0},poleAxis:{value:s}},vertexShader:Jn(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			varying vec3 vOutputDirection;

			uniform sampler2D envMap;
			uniform int samples;
			uniform float weights[ n ];
			uniform bool latitudinal;
			uniform float dTheta;
			uniform float mipInt;
			uniform vec3 poleAxis;

			#define ENVMAP_TYPE_CUBE_UV
			#include <cube_uv_reflection_fragment>

			vec3 getSample( float theta, vec3 axis ) {

				float cosTheta = cos( theta );
				// Rodrigues' axis-angle rotation
				vec3 sampleDirection = vOutputDirection * cosTheta
					+ cross( axis, vOutputDirection ) * sin( theta )
					+ axis * dot( axis, vOutputDirection ) * ( 1.0 - cosTheta );

				return bilinearCubeUV( envMap, sampleDirection, mipInt );

			}

			void main() {

				vec3 axis = latitudinal ? poleAxis : cross( poleAxis, vOutputDirection );

				if ( all( equal( axis, vec3( 0.0 ) ) ) ) {

					axis = vec3( vOutputDirection.z, 0.0, - vOutputDirection.x );

				}

				axis = normalize( axis );

				gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );
				gl_FragColor.rgb += weights[ 0 ] * getSample( 0.0, axis );

				for ( int i = 1; i < n; i++ ) {

					if ( i >= samples ) {

						break;

					}

					float theta = dTheta * float( i );
					gl_FragColor.rgb += weights[ i ] * getSample( -1.0 * theta, axis );
					gl_FragColor.rgb += weights[ i ] * getSample( theta, axis );

				}

			}
		`,blending:wt,depthTest:!1,depthWrite:!1})}function qi(){return new yt({name:"EquirectangularToCubeUV",uniforms:{envMap:{value:null}},vertexShader:Jn(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			varying vec3 vOutputDirection;

			uniform sampler2D envMap;

			#include <common>

			void main() {

				vec3 outputDirection = normalize( vOutputDirection );
				vec2 uv = equirectUv( outputDirection );

				gl_FragColor = vec4( texture2D ( envMap, uv ).rgb, 1.0 );

			}
		`,blending:wt,depthTest:!1,depthWrite:!1})}function Ki(){return new yt({name:"CubemapToCubeUV",uniforms:{envMap:{value:null},flipEnvMap:{value:-1}},vertexShader:Jn(),fragmentShader:`

			precision mediump float;
			precision mediump int;

			uniform float flipEnvMap;

			varying vec3 vOutputDirection;

			uniform samplerCube envMap;

			void main() {

				gl_FragColor = textureCube( envMap, vec3( flipEnvMap * vOutputDirection.x, vOutputDirection.yz ) );

			}
		`,blending:wt,depthTest:!1,depthWrite:!1})}function Jn(){return`

		precision mediump float;
		precision mediump int;

		attribute float faceIndex;

		varying vec3 vOutputDirection;

		// RH coordinate system; PMREM face-indexing convention
		vec3 getDirection( vec2 uv, float face ) {

			uv = 2.0 * uv - 1.0;

			vec3 direction = vec3( uv, 1.0 );

			if ( face == 0.0 ) {

				direction = direction.zyx; // ( 1, v, u ) pos x

			} else if ( face == 1.0 ) {

				direction = direction.xzy;
				direction.xz *= -1.0; // ( -u, 1, -v ) pos y

			} else if ( face == 2.0 ) {

				direction.x *= -1.0; // ( -u, v, 1 ) pos z

			} else if ( face == 3.0 ) {

				direction = direction.zyx;
				direction.xz *= -1.0; // ( -1, v, -u ) neg x

			} else if ( face == 4.0 ) {

				direction = direction.xzy;
				direction.xy *= -1.0; // ( -u, -1, v ) neg y

			} else if ( face == 5.0 ) {

				direction.z *= -1.0; // ( u, v, -1 ) neg z

			}

			return direction;

		}

		void main() {

			vOutputDirection = getDirection( uv, faceIndex );
			gl_Position = vec4( position, 1.0 );

		}
	`}function ul(e){let n=new WeakMap,t=null;function i(f){if(f&&f.isTexture){const P=f.mapping,v=P===qn||P===Kn,D=P===an||P===Wt;if(v||D){let T=n.get(f);const m=T!==void 0?T.texture.pmremVersion:0;if(f.isRenderTargetTexture&&f.pmremVersion!==m)return t===null&&(t=new Xi(e)),T=v?t.fromEquirectangular(f,T):t.fromCubemap(f,T),T.texture.pmremVersion=f.pmremVersion,n.set(f,T),T.texture;if(T!==void 0)return T.texture;{const _=f.image;return v&&_&&_.height>0||D&&_&&s(_)?(t===null&&(t=new Xi(e)),T=v?t.fromEquirectangular(f):t.fromCubemap(f),T.texture.pmremVersion=f.pmremVersion,n.set(f,T),f.addEventListener("dispose",a),T.texture):null}}}return f}function s(f){let P=0;const v=6;for(let D=0;D<v;D++)f[D]!==void 0&&P++;return P===v}function a(f){const P=f.target;P.removeEventListener("dispose",a);const v=n.get(P);v!==void 0&&(n.delete(P),v.dispose())}function h(){n=new WeakMap,t!==null&&(t.dispose(),t=null)}return{get:i,dispose:h}}function pl(e){const n={};function t(i){if(n[i]!==void 0)return n[i];let s;switch(i){case"WEBGL_depth_texture":s=e.getExtension("WEBGL_depth_texture")||e.getExtension("MOZ_WEBGL_depth_texture")||e.getExtension("WEBKIT_WEBGL_depth_texture");break;case"EXT_texture_filter_anisotropic":s=e.getExtension("EXT_texture_filter_anisotropic")||e.getExtension("MOZ_EXT_texture_filter_anisotropic")||e.getExtension("WEBKIT_EXT_texture_filter_anisotropic");break;case"WEBGL_compressed_texture_s3tc":s=e.getExtension("WEBGL_compressed_texture_s3tc")||e.getExtension("MOZ_WEBGL_compressed_texture_s3tc")||e.getExtension("WEBKIT_WEBGL_compressed_texture_s3tc");break;case"WEBGL_compressed_texture_pvrtc":s=e.getExtension("WEBGL_compressed_texture_pvrtc")||e.getExtension("WEBKIT_WEBGL_compressed_texture_pvrtc");break;default:s=e.getExtension(i)}return n[i]=s,s}return{has:function(i){return t(i)!==null},init:function(){t("EXT_color_buffer_float"),t("WEBGL_clip_cull_distance"),t("OES_texture_float_linear"),t("EXT_color_buffer_half_float"),t("WEBGL_multisampled_render_to_texture"),t("WEBGL_render_shared_exponent")},get:function(i){const s=t(i);return s===null&&Ft("THREE.WebGLRenderer: "+i+" extension not supported."),s}}}function hl(e,n,t,i){const s={},a=new WeakMap;function h(T){const m=T.target;m.index!==null&&n.remove(m.index);for(const U in m.attributes)n.remove(m.attributes[U]);m.removeEventListener("dispose",h),delete s[m.id];const _=a.get(m);_&&(n.remove(_),a.delete(m)),i.releaseStatesOfGeometry(m),m.isInstancedBufferGeometry===!0&&delete m._maxInstanceCount,t.memory.geometries--}function f(T,m){return s[m.id]===!0||(m.addEventListener("dispose",h),s[m.id]=!0,t.memory.geometries++),m}function P(T){const m=T.attributes;for(const _ in m)n.update(m[_],e.ARRAY_BUFFER)}function v(T){const m=[],_=T.index,U=T.attributes.position;let b=0;if(_!==null){const y=_.array;b=_.version;for(let A=0,g=y.length;A<g;A+=3){const w=y[A+0],S=y[A+1],R=y[A+2];m.push(w,S,S,R,R,w)}}else if(U!==void 0){const y=U.array;b=U.version;for(let A=0,g=y.length/3-1;A<g;A+=3){const w=A+0,S=A+1,R=A+2;m.push(w,S,S,R,R,w)}}else return;const l=new(Za(m)?Ka:$a)(m,1);l.version=b;const r=a.get(T);r&&n.remove(r),a.set(T,l)}function D(T){const m=a.get(T);if(m){const _=T.index;_!==null&&m.version<_.version&&v(T)}else v(T);return a.get(T)}return{get:f,update:P,getWireframeAttribute:D}}function ml(e,n,t){let i;function s(m){i=m}let a,h;function f(m){a=m.type,h=m.bytesPerElement}function P(m,_){e.drawElements(i,_,a,m*h),t.update(_,i,1)}function v(m,_,U){U!==0&&(e.drawElementsInstanced(i,_,a,m*h,U),t.update(_,i,U))}function D(m,_,U){if(U===0)return;n.get("WEBGL_multi_draw").multiDrawElementsWEBGL(i,_,0,a,m,0,U);let l=0;for(let r=0;r<U;r++)l+=_[r];t.update(l,i,1)}function T(m,_,U,b){if(U===0)return;const l=n.get("WEBGL_multi_draw");if(l===null)for(let r=0;r<m.length;r++)v(m[r]/h,_[r],b[r]);else{l.multiDrawElementsInstancedWEBGL(i,_,0,a,m,0,b,0,U);let r=0;for(let y=0;y<U;y++)r+=_[y]*b[y];t.update(r,i,1)}}this.setMode=s,this.setIndex=f,this.render=P,this.renderInstances=v,this.renderMultiDraw=D,this.renderMultiDrawInstances=T}function _l(e){const n={geometries:0,textures:0},t={frame:0,calls:0,triangles:0,points:0,lines:0};function i(a,h,f){switch(t.calls++,h){case e.TRIANGLES:t.triangles+=f*(a/3);break;case e.LINES:t.lines+=f*(a/2);break;case e.LINE_STRIP:t.lines+=f*(a-1);break;case e.LINE_LOOP:t.lines+=f*a;break;case e.POINTS:t.points+=f*a;break;default:console.error("THREE.WebGLInfo: Unknown draw mode:",h);break}}function s(){t.calls=0,t.triangles=0,t.points=0,t.lines=0}return{memory:n,render:t,programs:null,autoReset:!0,reset:s,update:i}}function gl(e,n,t){const i=new WeakMap,s=new ft;function a(h,f,P){const v=h.morphTargetInfluences,D=f.morphAttributes.position||f.morphAttributes.normal||f.morphAttributes.color,T=D!==void 0?D.length:0;let m=i.get(f);if(m===void 0||m.count!==T){let p=function(){R.dispose(),i.delete(f),f.removeEventListener("dispose",p)};m!==void 0&&m.texture.dispose();const _=f.morphAttributes.position!==void 0,U=f.morphAttributes.normal!==void 0,b=f.morphAttributes.color!==void 0,l=f.morphAttributes.position||[],r=f.morphAttributes.normal||[],y=f.morphAttributes.color||[];let A=0;_===!0&&(A=1),U===!0&&(A=2),b===!0&&(A=3);let g=f.attributes.position.count*A,w=1;g>n.maxTextureSize&&(w=Math.ceil(g/n.maxTextureSize),g=n.maxTextureSize);const S=new Float32Array(g*w*4*T),R=new Pr(S,g,w,T);R.type=Dt,R.needsUpdate=!0;const N=A*4;for(let d=0;d<T;d++){const M=l[d],H=r[d],G=y[d],z=g*w*4*d;for(let Z=0;Z<M.count;Z++){const W=Z*N;_===!0&&(s.fromBufferAttribute(M,Z),S[z+W+0]=s.x,S[z+W+1]=s.y,S[z+W+2]=s.z,S[z+W+3]=0),U===!0&&(s.fromBufferAttribute(H,Z),S[z+W+4]=s.x,S[z+W+5]=s.y,S[z+W+6]=s.z,S[z+W+7]=0),b===!0&&(s.fromBufferAttribute(G,Z),S[z+W+8]=s.x,S[z+W+9]=s.y,S[z+W+10]=s.z,S[z+W+11]=G.itemSize===4?s.w:1)}}m={count:T,texture:R,size:new nt(g,w)},i.set(f,m),f.addEventListener("dispose",p)}if(h.isInstancedMesh===!0&&h.morphTexture!==null)P.getUniforms().setValue(e,"morphTexture",h.morphTexture,t);else{let _=0;for(let b=0;b<v.length;b++)_+=v[b];const U=f.morphTargetsRelative?1:1-_;P.getUniforms().setValue(e,"morphTargetBaseInfluence",U),P.getUniforms().setValue(e,"morphTargetInfluences",v)}P.getUniforms().setValue(e,"morphTargetsTexture",m.texture,t),P.getUniforms().setValue(e,"morphTargetsTextureSize",m.size)}return{update:a}}function vl(e,n,t,i){let s=new WeakMap;function a(P){const v=i.render.frame,D=P.geometry,T=n.get(P,D);if(s.get(T)!==v&&(n.update(T),s.set(T,v)),P.isInstancedMesh&&(P.hasEventListener("dispose",f)===!1&&P.addEventListener("dispose",f),s.get(P)!==v&&(t.update(P.instanceMatrix,e.ARRAY_BUFFER),P.instanceColor!==null&&t.update(P.instanceColor,e.ARRAY_BUFFER),s.set(P,v))),P.isSkinnedMesh){const m=P.skeleton;s.get(m)!==v&&(m.update(),s.set(m,v))}return T}function h(){s=new WeakMap}function f(P){const v=P.target;v.removeEventListener("dispose",f),t.remove(v.instanceMatrix),v.instanceColor!==null&&t.remove(v.instanceColor)}return{update:a,dispose:h}}const yr=new Tr,$i=new _r(1,1),Nr=new Pr,Or=new so,Fr=new oo,Zi=[],Qi=[],Ji=new Float32Array(16),ji=new Float32Array(9),er=new Float32Array(4);function Xt(e,n,t){const i=e[0];if(i<=0||i>0)return e;const s=n*t;let a=Zi[s];if(a===void 0&&(a=new Float32Array(s),Zi[s]=a),n!==0){i.toArray(a,0);for(let h=1,f=0;h!==n;++h)f+=t,e[h].toArray(a,f)}return a}function it(e,n){if(e.length!==n.length)return!1;for(let t=0,i=e.length;t<i;t++)if(e[t]!==n[t])return!1;return!0}function rt(e,n){for(let t=0,i=n.length;t<i;t++)e[t]=n[t]}function An(e,n){let t=Qi[n];t===void 0&&(t=new Int32Array(n),Qi[n]=t);for(let i=0;i!==n;++i)t[i]=e.allocateTextureUnit();return t}function El(e,n){const t=this.cache;t[0]!==n&&(e.uniform1f(this.addr,n),t[0]=n)}function Sl(e,n){const t=this.cache;if(n.x!==void 0)(t[0]!==n.x||t[1]!==n.y)&&(e.uniform2f(this.addr,n.x,n.y),t[0]=n.x,t[1]=n.y);else{if(it(t,n))return;e.uniform2fv(this.addr,n),rt(t,n)}}function Ml(e,n){const t=this.cache;if(n.x!==void 0)(t[0]!==n.x||t[1]!==n.y||t[2]!==n.z)&&(e.uniform3f(this.addr,n.x,n.y,n.z),t[0]=n.x,t[1]=n.y,t[2]=n.z);else if(n.r!==void 0)(t[0]!==n.r||t[1]!==n.g||t[2]!==n.b)&&(e.uniform3f(this.addr,n.r,n.g,n.b),t[0]=n.r,t[1]=n.g,t[2]=n.b);else{if(it(t,n))return;e.uniform3fv(this.addr,n),rt(t,n)}}function Tl(e,n){const t=this.cache;if(n.x!==void 0)(t[0]!==n.x||t[1]!==n.y||t[2]!==n.z||t[3]!==n.w)&&(e.uniform4f(this.addr,n.x,n.y,n.z,n.w),t[0]=n.x,t[1]=n.y,t[2]=n.z,t[3]=n.w);else{if(it(t,n))return;e.uniform4fv(this.addr,n),rt(t,n)}}function xl(e,n){const t=this.cache,i=n.elements;if(i===void 0){if(it(t,n))return;e.uniformMatrix2fv(this.addr,!1,n),rt(t,n)}else{if(it(t,i))return;er.set(i),e.uniformMatrix2fv(this.addr,!1,er),rt(t,i)}}function Al(e,n){const t=this.cache,i=n.elements;if(i===void 0){if(it(t,n))return;e.uniformMatrix3fv(this.addr,!1,n),rt(t,n)}else{if(it(t,i))return;ji.set(i),e.uniformMatrix3fv(this.addr,!1,ji),rt(t,i)}}function Rl(e,n){const t=this.cache,i=n.elements;if(i===void 0){if(it(t,n))return;e.uniformMatrix4fv(this.addr,!1,n),rt(t,n)}else{if(it(t,i))return;Ji.set(i),e.uniformMatrix4fv(this.addr,!1,Ji),rt(t,i)}}function Cl(e,n){const t=this.cache;t[0]!==n&&(e.uniform1i(this.addr,n),t[0]=n)}function bl(e,n){const t=this.cache;if(n.x!==void 0)(t[0]!==n.x||t[1]!==n.y)&&(e.uniform2i(this.addr,n.x,n.y),t[0]=n.x,t[1]=n.y);else{if(it(t,n))return;e.uniform2iv(this.addr,n),rt(t,n)}}function Pl(e,n){const t=this.cache;if(n.x!==void 0)(t[0]!==n.x||t[1]!==n.y||t[2]!==n.z)&&(e.uniform3i(this.addr,n.x,n.y,n.z),t[0]=n.x,t[1]=n.y,t[2]=n.z);else{if(it(t,n))return;e.uniform3iv(this.addr,n),rt(t,n)}}function Ll(e,n){const t=this.cache;if(n.x!==void 0)(t[0]!==n.x||t[1]!==n.y||t[2]!==n.z||t[3]!==n.w)&&(e.uniform4i(this.addr,n.x,n.y,n.z,n.w),t[0]=n.x,t[1]=n.y,t[2]=n.z,t[3]=n.w);else{if(it(t,n))return;e.uniform4iv(this.addr,n),rt(t,n)}}function Ul(e,n){const t=this.cache;t[0]!==n&&(e.uniform1ui(this.addr,n),t[0]=n)}function Dl(e,n){const t=this.cache;if(n.x!==void 0)(t[0]!==n.x||t[1]!==n.y)&&(e.uniform2ui(this.addr,n.x,n.y),t[0]=n.x,t[1]=n.y);else{if(it(t,n))return;e.uniform2uiv(this.addr,n),rt(t,n)}}function wl(e,n){const t=this.cache;if(n.x!==void 0)(t[0]!==n.x||t[1]!==n.y||t[2]!==n.z)&&(e.uniform3ui(this.addr,n.x,n.y,n.z),t[0]=n.x,t[1]=n.y,t[2]=n.z);else{if(it(t,n))return;e.uniform3uiv(this.addr,n),rt(t,n)}}function Il(e,n){const t=this.cache;if(n.x!==void 0)(t[0]!==n.x||t[1]!==n.y||t[2]!==n.z||t[3]!==n.w)&&(e.uniform4ui(this.addr,n.x,n.y,n.z,n.w),t[0]=n.x,t[1]=n.y,t[2]=n.z,t[3]=n.w);else{if(it(t,n))return;e.uniform4uiv(this.addr,n),rt(t,n)}}function yl(e,n,t){const i=this.cache,s=t.allocateTextureUnit();i[0]!==s&&(e.uniform1i(this.addr,s),i[0]=s);let a;this.type===e.SAMPLER_2D_SHADOW?($i.compareFunction=gr,a=$i):a=yr,t.setTexture2D(n||a,s)}function Nl(e,n,t){const i=this.cache,s=t.allocateTextureUnit();i[0]!==s&&(e.uniform1i(this.addr,s),i[0]=s),t.setTexture3D(n||Or,s)}function Ol(e,n,t){const i=this.cache,s=t.allocateTextureUnit();i[0]!==s&&(e.uniform1i(this.addr,s),i[0]=s),t.setTextureCube(n||Fr,s)}function Fl(e,n,t){const i=this.cache,s=t.allocateTextureUnit();i[0]!==s&&(e.uniform1i(this.addr,s),i[0]=s),t.setTexture2DArray(n||Nr,s)}function Bl(e){switch(e){case 5126:return El;case 35664:return Sl;case 35665:return Ml;case 35666:return Tl;case 35674:return xl;case 35675:return Al;case 35676:return Rl;case 5124:case 35670:return Cl;case 35667:case 35671:return bl;case 35668:case 35672:return Pl;case 35669:case 35673:return Ll;case 5125:return Ul;case 36294:return Dl;case 36295:return wl;case 36296:return Il;case 35678:case 36198:case 36298:case 36306:case 35682:return yl;case 35679:case 36299:case 36307:return Nl;case 35680:case 36300:case 36308:case 36293:return Ol;case 36289:case 36303:case 36311:case 36292:return Fl}}function Gl(e,n){e.uniform1fv(this.addr,n)}function Hl(e,n){const t=Xt(n,this.size,2);e.uniform2fv(this.addr,t)}function Vl(e,n){const t=Xt(n,this.size,3);e.uniform3fv(this.addr,t)}function kl(e,n){const t=Xt(n,this.size,4);e.uniform4fv(this.addr,t)}function zl(e,n){const t=Xt(n,this.size,4);e.uniformMatrix2fv(this.addr,!1,t)}function Wl(e,n){const t=Xt(n,this.size,9);e.uniformMatrix3fv(this.addr,!1,t)}function Xl(e,n){const t=Xt(n,this.size,16);e.uniformMatrix4fv(this.addr,!1,t)}function Yl(e,n){e.uniform1iv(this.addr,n)}function ql(e,n){e.uniform2iv(this.addr,n)}function Kl(e,n){e.uniform3iv(this.addr,n)}function $l(e,n){e.uniform4iv(this.addr,n)}function Zl(e,n){e.uniform1uiv(this.addr,n)}function Ql(e,n){e.uniform2uiv(this.addr,n)}function Jl(e,n){e.uniform3uiv(this.addr,n)}function jl(e,n){e.uniform4uiv(this.addr,n)}function ef(e,n,t){const i=this.cache,s=n.length,a=An(t,s);it(i,a)||(e.uniform1iv(this.addr,a),rt(i,a));for(let h=0;h!==s;++h)t.setTexture2D(n[h]||yr,a[h])}function tf(e,n,t){const i=this.cache,s=n.length,a=An(t,s);it(i,a)||(e.uniform1iv(this.addr,a),rt(i,a));for(let h=0;h!==s;++h)t.setTexture3D(n[h]||Or,a[h])}function nf(e,n,t){const i=this.cache,s=n.length,a=An(t,s);it(i,a)||(e.uniform1iv(this.addr,a),rt(i,a));for(let h=0;h!==s;++h)t.setTextureCube(n[h]||Fr,a[h])}function rf(e,n,t){const i=this.cache,s=n.length,a=An(t,s);it(i,a)||(e.uniform1iv(this.addr,a),rt(i,a));for(let h=0;h!==s;++h)t.setTexture2DArray(n[h]||Nr,a[h])}function af(e){switch(e){case 5126:return Gl;case 35664:return Hl;case 35665:return Vl;case 35666:return kl;case 35674:return zl;case 35675:return Wl;case 35676:return Xl;case 5124:case 35670:return Yl;case 35667:case 35671:return ql;case 35668:case 35672:return Kl;case 35669:case 35673:return $l;case 5125:return Zl;case 36294:return Ql;case 36295:return Jl;case 36296:return jl;case 35678:case 36198:case 36298:case 36306:case 35682:return ef;case 35679:case 36299:case 36307:return tf;case 35680:case 36300:case 36308:case 36293:return nf;case 36289:case 36303:case 36311:case 36292:return rf}}class of{constructor(n,t,i){this.id=n,this.addr=i,this.cache=[],this.type=t.type,this.setValue=Bl(t.type)}}class sf{constructor(n,t,i){this.id=n,this.addr=i,this.cache=[],this.type=t.type,this.size=t.size,this.setValue=af(t.type)}}class cf{constructor(n){this.id=n,this.seq=[],this.map={}}setValue(n,t,i){const s=this.seq;for(let a=0,h=s.length;a!==h;++a){const f=s[a];f.setValue(n,t[f.id],i)}}}const Bn=/(\w+)(\])?(\[|\.)?/g;function tr(e,n){e.seq.push(n),e.map[n.id]=n}function lf(e,n,t){const i=e.name,s=i.length;for(Bn.lastIndex=0;;){const a=Bn.exec(i),h=Bn.lastIndex;let f=a[1];const P=a[2]==="]",v=a[3];if(P&&(f=f|0),v===void 0||v==="["&&h+2===s){tr(t,v===void 0?new of(f,e,n):new sf(f,e,n));break}else{let T=t.map[f];T===void 0&&(T=new cf(f),tr(t,T)),t=T}}}class gn{constructor(n,t){this.seq=[],this.map={};const i=n.getProgramParameter(t,n.ACTIVE_UNIFORMS);for(let s=0;s<i;++s){const a=n.getActiveUniform(t,s),h=n.getUniformLocation(t,a.name);lf(a,h,this)}}setValue(n,t,i,s){const a=this.map[t];a!==void 0&&a.setValue(n,i,s)}setOptional(n,t,i){const s=t[i];s!==void 0&&this.setValue(n,i,s)}static upload(n,t,i,s){for(let a=0,h=t.length;a!==h;++a){const f=t[a],P=i[f.id];P.needsUpdate!==!1&&f.setValue(n,P.value,s)}}static seqWithValue(n,t){const i=[];for(let s=0,a=n.length;s!==a;++s){const h=n[s];h.id in t&&i.push(h)}return i}}function nr(e,n,t){const i=e.createShader(n);return e.shaderSource(i,t),e.compileShader(i),i}const ff=37297;let df=0;function uf(e,n){const t=e.split(`
`),i=[],s=Math.max(n-6,0),a=Math.min(n+6,t.length);for(let h=s;h<a;h++){const f=h+1;i.push(`${f===n?">":" "} ${f}: ${t[h]}`)}return i.join(`
`)}const ir=new Be;function pf(e){tt._getMatrix(ir,tt.workingColorSpace,e);const n=`mat3( ${ir.elements.map(t=>t.toFixed(4))} )`;switch(tt.getTransfer(e)){case Dr:return[n,"LinearTransferOETF"];case qe:return[n,"sRGBTransferOETF"];default:return console.warn("THREE.WebGLProgram: Unsupported color space: ",e),[n,"LinearTransferOETF"]}}function rr(e,n,t){const i=e.getShaderParameter(n,e.COMPILE_STATUS),s=e.getShaderInfoLog(n).trim();if(i&&s==="")return"";const a=/ERROR: 0:(\d+)/.exec(s);if(a){const h=parseInt(a[1]);return t.toUpperCase()+`

`+s+`

`+uf(e.getShaderSource(n),h)}else return s}function hf(e,n){const t=pf(n);return[`vec4 ${e}( vec4 value ) {`,`	return ${t[1]}( vec4( value.rgb * ${t[0]}, value.a ) );`,"}"].join(`
`)}function mf(e,n){let t;switch(n){case ao:t="Linear";break;case ro:t="Reinhard";break;case io:t="Cineon";break;case no:t="ACESFilmic";break;case to:t="AgX";break;case eo:t="Neutral";break;case ja:t="Custom";break;default:console.warn("THREE.WebGLProgram: Unsupported toneMapping:",n),t="Linear"}return"vec3 "+e+"( vec3 color ) { return "+t+"ToneMapping( color ); }"}const hn=new ke;function _f(){tt.getLuminanceCoefficients(hn);const e=hn.x.toFixed(4),n=hn.y.toFixed(4),t=hn.z.toFixed(4);return["float luminance( const in vec3 rgb ) {",`	const vec3 weights = vec3( ${e}, ${n}, ${t} );`,"	return dot( weights, rgb );","}"].join(`
`)}function gf(e){return[e.extensionClipCullDistance?"#extension GL_ANGLE_clip_cull_distance : require":"",e.extensionMultiDraw?"#extension GL_ANGLE_multi_draw : require":""].filter(jt).join(`
`)}function vf(e){const n=[];for(const t in e){const i=e[t];i!==!1&&n.push("#define "+t+" "+i)}return n.join(`
`)}function Ef(e,n){const t={},i=e.getProgramParameter(n,e.ACTIVE_ATTRIBUTES);for(let s=0;s<i;s++){const a=e.getActiveAttrib(n,s),h=a.name;let f=1;a.type===e.FLOAT_MAT2&&(f=2),a.type===e.FLOAT_MAT3&&(f=3),a.type===e.FLOAT_MAT4&&(f=4),t[h]={type:a.type,location:e.getAttribLocation(n,h),locationSize:f}}return t}function jt(e){return e!==""}function ar(e,n){const t=n.numSpotLightShadows+n.numSpotLightMaps-n.numSpotLightShadowsWithMaps;return e.replace(/NUM_DIR_LIGHTS/g,n.numDirLights).replace(/NUM_SPOT_LIGHTS/g,n.numSpotLights).replace(/NUM_SPOT_LIGHT_MAPS/g,n.numSpotLightMaps).replace(/NUM_SPOT_LIGHT_COORDS/g,t).replace(/NUM_RECT_AREA_LIGHTS/g,n.numRectAreaLights).replace(/NUM_POINT_LIGHTS/g,n.numPointLights).replace(/NUM_HEMI_LIGHTS/g,n.numHemiLights).replace(/NUM_DIR_LIGHT_SHADOWS/g,n.numDirLightShadows).replace(/NUM_SPOT_LIGHT_SHADOWS_WITH_MAPS/g,n.numSpotLightShadowsWithMaps).replace(/NUM_SPOT_LIGHT_SHADOWS/g,n.numSpotLightShadows).replace(/NUM_POINT_LIGHT_SHADOWS/g,n.numPointLightShadows)}function or(e,n){return e.replace(/NUM_CLIPPING_PLANES/g,n.numClippingPlanes).replace(/UNION_CLIPPING_PLANES/g,n.numClippingPlanes-n.numClipIntersection)}const Sf=/^[ \t]*#include +<([\w\d./]+)>/gm;function Zn(e){return e.replace(Sf,Tf)}const Mf=new Map;function Tf(e,n){let t=Pe[n];if(t===void 0){const i=Mf.get(n);if(i!==void 0)t=Pe[i],console.warn('THREE.WebGLRenderer: Shader chunk "%s" has been deprecated. Use "%s" instead.',n,i);else throw new Error("Can not resolve #include <"+n+">")}return Zn(t)}const xf=/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g;function sr(e){return e.replace(xf,Af)}function Af(e,n,t,i){let s="";for(let a=parseInt(n);a<parseInt(t);a++)s+=i.replace(/\[\s*i\s*\]/g,"[ "+a+" ]").replace(/UNROLLED_LOOP_INDEX/g,a);return s}function cr(e){let n=`precision ${e.precision} float;
	precision ${e.precision} int;
	precision ${e.precision} sampler2D;
	precision ${e.precision} samplerCube;
	precision ${e.precision} sampler3D;
	precision ${e.precision} sampler2DArray;
	precision ${e.precision} sampler2DShadow;
	precision ${e.precision} samplerCubeShadow;
	precision ${e.precision} sampler2DArrayShadow;
	precision ${e.precision} isampler2D;
	precision ${e.precision} isampler3D;
	precision ${e.precision} isamplerCube;
	precision ${e.precision} isampler2DArray;
	precision ${e.precision} usampler2D;
	precision ${e.precision} usampler3D;
	precision ${e.precision} usamplerCube;
	precision ${e.precision} usampler2DArray;
	`;return e.precision==="highp"?n+=`
#define HIGH_PRECISION`:e.precision==="mediump"?n+=`
#define MEDIUM_PRECISION`:e.precision==="lowp"&&(n+=`
#define LOW_PRECISION`),n}function Rf(e){let n="SHADOWMAP_TYPE_BASIC";return e.shadowMapType===Er?n="SHADOWMAP_TYPE_PCF":e.shadowMapType===Ja?n="SHADOWMAP_TYPE_PCF_SOFT":e.shadowMapType===Tt&&(n="SHADOWMAP_TYPE_VSM"),n}function Cf(e){let n="ENVMAP_TYPE_CUBE";if(e.envMap)switch(e.envMapMode){case an:case Wt:n="ENVMAP_TYPE_CUBE";break;case xn:n="ENVMAP_TYPE_CUBE_UV";break}return n}function bf(e){let n="ENVMAP_MODE_REFLECTION";if(e.envMap)switch(e.envMapMode){case Wt:n="ENVMAP_MODE_REFRACTION";break}return n}function Pf(e){let n="ENVMAP_BLENDING_NONE";if(e.envMap)switch(e.combine){case uo:n="ENVMAP_BLENDING_MULTIPLY";break;case fo:n="ENVMAP_BLENDING_MIX";break;case lo:n="ENVMAP_BLENDING_ADD";break}return n}function Lf(e){const n=e.envMapCubeUVHeight;if(n===null)return null;const t=Math.log2(n)-2,i=1/n;return{texelWidth:1/(3*Math.max(Math.pow(2,t),112)),texelHeight:i,maxMip:t}}function Uf(e,n,t,i){const s=e.getContext(),a=t.defines;let h=t.vertexShader,f=t.fragmentShader;const P=Rf(t),v=Cf(t),D=bf(t),T=Pf(t),m=Lf(t),_=gf(t),U=vf(a),b=s.createProgram();let l,r,y=t.glslVersion?"#version "+t.glslVersion+`
`:"";t.isRawShaderMaterial?(l=["#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,U].filter(jt).join(`
`),l.length>0&&(l+=`
`),r=["#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,U].filter(jt).join(`
`),r.length>0&&(r+=`
`)):(l=[cr(t),"#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,U,t.extensionClipCullDistance?"#define USE_CLIP_DISTANCE":"",t.batching?"#define USE_BATCHING":"",t.batchingColor?"#define USE_BATCHING_COLOR":"",t.instancing?"#define USE_INSTANCING":"",t.instancingColor?"#define USE_INSTANCING_COLOR":"",t.instancingMorph?"#define USE_INSTANCING_MORPH":"",t.useFog&&t.fog?"#define USE_FOG":"",t.useFog&&t.fogExp2?"#define FOG_EXP2":"",t.map?"#define USE_MAP":"",t.envMap?"#define USE_ENVMAP":"",t.envMap?"#define "+D:"",t.lightMap?"#define USE_LIGHTMAP":"",t.aoMap?"#define USE_AOMAP":"",t.bumpMap?"#define USE_BUMPMAP":"",t.normalMap?"#define USE_NORMALMAP":"",t.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",t.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",t.displacementMap?"#define USE_DISPLACEMENTMAP":"",t.emissiveMap?"#define USE_EMISSIVEMAP":"",t.anisotropy?"#define USE_ANISOTROPY":"",t.anisotropyMap?"#define USE_ANISOTROPYMAP":"",t.clearcoatMap?"#define USE_CLEARCOATMAP":"",t.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",t.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",t.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",t.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",t.specularMap?"#define USE_SPECULARMAP":"",t.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",t.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",t.roughnessMap?"#define USE_ROUGHNESSMAP":"",t.metalnessMap?"#define USE_METALNESSMAP":"",t.alphaMap?"#define USE_ALPHAMAP":"",t.alphaHash?"#define USE_ALPHAHASH":"",t.transmission?"#define USE_TRANSMISSION":"",t.transmissionMap?"#define USE_TRANSMISSIONMAP":"",t.thicknessMap?"#define USE_THICKNESSMAP":"",t.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",t.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",t.mapUv?"#define MAP_UV "+t.mapUv:"",t.alphaMapUv?"#define ALPHAMAP_UV "+t.alphaMapUv:"",t.lightMapUv?"#define LIGHTMAP_UV "+t.lightMapUv:"",t.aoMapUv?"#define AOMAP_UV "+t.aoMapUv:"",t.emissiveMapUv?"#define EMISSIVEMAP_UV "+t.emissiveMapUv:"",t.bumpMapUv?"#define BUMPMAP_UV "+t.bumpMapUv:"",t.normalMapUv?"#define NORMALMAP_UV "+t.normalMapUv:"",t.displacementMapUv?"#define DISPLACEMENTMAP_UV "+t.displacementMapUv:"",t.metalnessMapUv?"#define METALNESSMAP_UV "+t.metalnessMapUv:"",t.roughnessMapUv?"#define ROUGHNESSMAP_UV "+t.roughnessMapUv:"",t.anisotropyMapUv?"#define ANISOTROPYMAP_UV "+t.anisotropyMapUv:"",t.clearcoatMapUv?"#define CLEARCOATMAP_UV "+t.clearcoatMapUv:"",t.clearcoatNormalMapUv?"#define CLEARCOAT_NORMALMAP_UV "+t.clearcoatNormalMapUv:"",t.clearcoatRoughnessMapUv?"#define CLEARCOAT_ROUGHNESSMAP_UV "+t.clearcoatRoughnessMapUv:"",t.iridescenceMapUv?"#define IRIDESCENCEMAP_UV "+t.iridescenceMapUv:"",t.iridescenceThicknessMapUv?"#define IRIDESCENCE_THICKNESSMAP_UV "+t.iridescenceThicknessMapUv:"",t.sheenColorMapUv?"#define SHEEN_COLORMAP_UV "+t.sheenColorMapUv:"",t.sheenRoughnessMapUv?"#define SHEEN_ROUGHNESSMAP_UV "+t.sheenRoughnessMapUv:"",t.specularMapUv?"#define SPECULARMAP_UV "+t.specularMapUv:"",t.specularColorMapUv?"#define SPECULAR_COLORMAP_UV "+t.specularColorMapUv:"",t.specularIntensityMapUv?"#define SPECULAR_INTENSITYMAP_UV "+t.specularIntensityMapUv:"",t.transmissionMapUv?"#define TRANSMISSIONMAP_UV "+t.transmissionMapUv:"",t.thicknessMapUv?"#define THICKNESSMAP_UV "+t.thicknessMapUv:"",t.vertexTangents&&t.flatShading===!1?"#define USE_TANGENT":"",t.vertexColors?"#define USE_COLOR":"",t.vertexAlphas?"#define USE_COLOR_ALPHA":"",t.vertexUv1s?"#define USE_UV1":"",t.vertexUv2s?"#define USE_UV2":"",t.vertexUv3s?"#define USE_UV3":"",t.pointsUvs?"#define USE_POINTS_UV":"",t.flatShading?"#define FLAT_SHADED":"",t.skinning?"#define USE_SKINNING":"",t.morphTargets?"#define USE_MORPHTARGETS":"",t.morphNormals&&t.flatShading===!1?"#define USE_MORPHNORMALS":"",t.morphColors?"#define USE_MORPHCOLORS":"",t.morphTargetsCount>0?"#define MORPHTARGETS_TEXTURE_STRIDE "+t.morphTextureStride:"",t.morphTargetsCount>0?"#define MORPHTARGETS_COUNT "+t.morphTargetsCount:"",t.doubleSided?"#define DOUBLE_SIDED":"",t.flipSided?"#define FLIP_SIDED":"",t.shadowMapEnabled?"#define USE_SHADOWMAP":"",t.shadowMapEnabled?"#define "+P:"",t.sizeAttenuation?"#define USE_SIZEATTENUATION":"",t.numLightProbes>0?"#define USE_LIGHT_PROBES":"",t.logarithmicDepthBuffer?"#define USE_LOGDEPTHBUF":"",t.reverseDepthBuffer?"#define USE_REVERSEDEPTHBUF":"","uniform mat4 modelMatrix;","uniform mat4 modelViewMatrix;","uniform mat4 projectionMatrix;","uniform mat4 viewMatrix;","uniform mat3 normalMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;","#ifdef USE_INSTANCING","	attribute mat4 instanceMatrix;","#endif","#ifdef USE_INSTANCING_COLOR","	attribute vec3 instanceColor;","#endif","#ifdef USE_INSTANCING_MORPH","	uniform sampler2D morphTexture;","#endif","attribute vec3 position;","attribute vec3 normal;","attribute vec2 uv;","#ifdef USE_UV1","	attribute vec2 uv1;","#endif","#ifdef USE_UV2","	attribute vec2 uv2;","#endif","#ifdef USE_UV3","	attribute vec2 uv3;","#endif","#ifdef USE_TANGENT","	attribute vec4 tangent;","#endif","#if defined( USE_COLOR_ALPHA )","	attribute vec4 color;","#elif defined( USE_COLOR )","	attribute vec3 color;","#endif","#ifdef USE_SKINNING","	attribute vec4 skinIndex;","	attribute vec4 skinWeight;","#endif",`
`].filter(jt).join(`
`),r=[cr(t),"#define SHADER_TYPE "+t.shaderType,"#define SHADER_NAME "+t.shaderName,U,t.useFog&&t.fog?"#define USE_FOG":"",t.useFog&&t.fogExp2?"#define FOG_EXP2":"",t.alphaToCoverage?"#define ALPHA_TO_COVERAGE":"",t.map?"#define USE_MAP":"",t.matcap?"#define USE_MATCAP":"",t.envMap?"#define USE_ENVMAP":"",t.envMap?"#define "+v:"",t.envMap?"#define "+D:"",t.envMap?"#define "+T:"",m?"#define CUBEUV_TEXEL_WIDTH "+m.texelWidth:"",m?"#define CUBEUV_TEXEL_HEIGHT "+m.texelHeight:"",m?"#define CUBEUV_MAX_MIP "+m.maxMip+".0":"",t.lightMap?"#define USE_LIGHTMAP":"",t.aoMap?"#define USE_AOMAP":"",t.bumpMap?"#define USE_BUMPMAP":"",t.normalMap?"#define USE_NORMALMAP":"",t.normalMapObjectSpace?"#define USE_NORMALMAP_OBJECTSPACE":"",t.normalMapTangentSpace?"#define USE_NORMALMAP_TANGENTSPACE":"",t.emissiveMap?"#define USE_EMISSIVEMAP":"",t.anisotropy?"#define USE_ANISOTROPY":"",t.anisotropyMap?"#define USE_ANISOTROPYMAP":"",t.clearcoat?"#define USE_CLEARCOAT":"",t.clearcoatMap?"#define USE_CLEARCOATMAP":"",t.clearcoatRoughnessMap?"#define USE_CLEARCOAT_ROUGHNESSMAP":"",t.clearcoatNormalMap?"#define USE_CLEARCOAT_NORMALMAP":"",t.dispersion?"#define USE_DISPERSION":"",t.iridescence?"#define USE_IRIDESCENCE":"",t.iridescenceMap?"#define USE_IRIDESCENCEMAP":"",t.iridescenceThicknessMap?"#define USE_IRIDESCENCE_THICKNESSMAP":"",t.specularMap?"#define USE_SPECULARMAP":"",t.specularColorMap?"#define USE_SPECULAR_COLORMAP":"",t.specularIntensityMap?"#define USE_SPECULAR_INTENSITYMAP":"",t.roughnessMap?"#define USE_ROUGHNESSMAP":"",t.metalnessMap?"#define USE_METALNESSMAP":"",t.alphaMap?"#define USE_ALPHAMAP":"",t.alphaTest?"#define USE_ALPHATEST":"",t.alphaHash?"#define USE_ALPHAHASH":"",t.sheen?"#define USE_SHEEN":"",t.sheenColorMap?"#define USE_SHEEN_COLORMAP":"",t.sheenRoughnessMap?"#define USE_SHEEN_ROUGHNESSMAP":"",t.transmission?"#define USE_TRANSMISSION":"",t.transmissionMap?"#define USE_TRANSMISSIONMAP":"",t.thicknessMap?"#define USE_THICKNESSMAP":"",t.vertexTangents&&t.flatShading===!1?"#define USE_TANGENT":"",t.vertexColors||t.instancingColor||t.batchingColor?"#define USE_COLOR":"",t.vertexAlphas?"#define USE_COLOR_ALPHA":"",t.vertexUv1s?"#define USE_UV1":"",t.vertexUv2s?"#define USE_UV2":"",t.vertexUv3s?"#define USE_UV3":"",t.pointsUvs?"#define USE_POINTS_UV":"",t.gradientMap?"#define USE_GRADIENTMAP":"",t.flatShading?"#define FLAT_SHADED":"",t.doubleSided?"#define DOUBLE_SIDED":"",t.flipSided?"#define FLIP_SIDED":"",t.shadowMapEnabled?"#define USE_SHADOWMAP":"",t.shadowMapEnabled?"#define "+P:"",t.premultipliedAlpha?"#define PREMULTIPLIED_ALPHA":"",t.numLightProbes>0?"#define USE_LIGHT_PROBES":"",t.decodeVideoTexture?"#define DECODE_VIDEO_TEXTURE":"",t.decodeVideoTextureEmissive?"#define DECODE_VIDEO_TEXTURE_EMISSIVE":"",t.logarithmicDepthBuffer?"#define USE_LOGDEPTHBUF":"",t.reverseDepthBuffer?"#define USE_REVERSEDEPTHBUF":"","uniform mat4 viewMatrix;","uniform vec3 cameraPosition;","uniform bool isOrthographic;",t.toneMapping!==At?"#define TONE_MAPPING":"",t.toneMapping!==At?Pe.tonemapping_pars_fragment:"",t.toneMapping!==At?mf("toneMapping",t.toneMapping):"",t.dithering?"#define DITHERING":"",t.opaque?"#define OPAQUE":"",Pe.colorspace_pars_fragment,hf("linearToOutputTexel",t.outputColorSpace),_f(),t.useDepthPacking?"#define DEPTH_PACKING "+t.depthPacking:"",`
`].filter(jt).join(`
`)),h=Zn(h),h=ar(h,t),h=or(h,t),f=Zn(f),f=ar(f,t),f=or(f,t),h=sr(h),f=sr(f),t.isRawShaderMaterial!==!0&&(y=`#version 300 es
`,l=[_,"#define attribute in","#define varying out","#define texture2D texture"].join(`
`)+`
`+l,r=["#define varying in",t.glslVersion===Bi?"":"layout(location = 0) out highp vec4 pc_fragColor;",t.glslVersion===Bi?"":"#define gl_FragColor pc_fragColor","#define gl_FragDepthEXT gl_FragDepth","#define texture2D texture","#define textureCube texture","#define texture2DProj textureProj","#define texture2DLodEXT textureLod","#define texture2DProjLodEXT textureProjLod","#define textureCubeLodEXT textureLod","#define texture2DGradEXT textureGrad","#define texture2DProjGradEXT textureProjGrad","#define textureCubeGradEXT textureGrad"].join(`
`)+`
`+r);const A=y+l+h,g=y+r+f,w=nr(s,s.VERTEX_SHADER,A),S=nr(s,s.FRAGMENT_SHADER,g);s.attachShader(b,w),s.attachShader(b,S),t.index0AttributeName!==void 0?s.bindAttribLocation(b,0,t.index0AttributeName):t.morphTargets===!0&&s.bindAttribLocation(b,0,"position"),s.linkProgram(b);function R(M){if(e.debug.checkShaderErrors){const H=s.getProgramInfoLog(b).trim(),G=s.getShaderInfoLog(w).trim(),z=s.getShaderInfoLog(S).trim();let Z=!0,W=!0;if(s.getProgramParameter(b,s.LINK_STATUS)===!1)if(Z=!1,typeof e.debug.onShaderError=="function")e.debug.onShaderError(s,b,w,S);else{const j=rr(s,w,"vertex"),V=rr(s,S,"fragment");console.error("THREE.WebGLProgram: Shader Error "+s.getError()+" - VALIDATE_STATUS "+s.getProgramParameter(b,s.VALIDATE_STATUS)+`

Material Name: `+M.name+`
Material Type: `+M.type+`

Program Info Log: `+H+`
`+j+`
`+V)}else H!==""?console.warn("THREE.WebGLProgram: Program Info Log:",H):(G===""||z==="")&&(W=!1);W&&(M.diagnostics={runnable:Z,programLog:H,vertexShader:{log:G,prefix:l},fragmentShader:{log:z,prefix:r}})}s.deleteShader(w),s.deleteShader(S),N=new gn(s,b),p=Ef(s,b)}let N;this.getUniforms=function(){return N===void 0&&R(this),N};let p;this.getAttributes=function(){return p===void 0&&R(this),p};let d=t.rendererExtensionParallelShaderCompile===!1;return this.isReady=function(){return d===!1&&(d=s.getProgramParameter(b,ff)),d},this.destroy=function(){i.releaseStatesOfProgram(this),s.deleteProgram(b),this.program=void 0},this.type=t.shaderType,this.name=t.shaderName,this.id=df++,this.cacheKey=n,this.usedTimes=1,this.program=b,this.vertexShader=w,this.fragmentShader=S,this}let Df=0;class wf{constructor(){this.shaderCache=new Map,this.materialCache=new Map}update(n){const t=n.vertexShader,i=n.fragmentShader,s=this._getShaderStage(t),a=this._getShaderStage(i),h=this._getShaderCacheForMaterial(n);return h.has(s)===!1&&(h.add(s),s.usedTimes++),h.has(a)===!1&&(h.add(a),a.usedTimes++),this}remove(n){const t=this.materialCache.get(n);for(const i of t)i.usedTimes--,i.usedTimes===0&&this.shaderCache.delete(i.code);return this.materialCache.delete(n),this}getVertexShaderID(n){return this._getShaderStage(n.vertexShader).id}getFragmentShaderID(n){return this._getShaderStage(n.fragmentShader).id}dispose(){this.shaderCache.clear(),this.materialCache.clear()}_getShaderCacheForMaterial(n){const t=this.materialCache;let i=t.get(n);return i===void 0&&(i=new Set,t.set(n,i)),i}_getShaderStage(n){const t=this.shaderCache;let i=t.get(n);return i===void 0&&(i=new If(n),t.set(n,i)),i}}class If{constructor(n){this.id=Df++,this.code=n,this.usedTimes=0}}function yf(e,n,t,i,s,a,h){const f=new Qa,P=new wf,v=new Set,D=[],T=s.logarithmicDepthBuffer,m=s.vertexTextures;let _=s.precision;const U={MeshDepthMaterial:"depth",MeshDistanceMaterial:"distanceRGBA",MeshNormalMaterial:"normal",MeshBasicMaterial:"basic",MeshLambertMaterial:"lambert",MeshPhongMaterial:"phong",MeshToonMaterial:"toon",MeshStandardMaterial:"physical",MeshPhysicalMaterial:"physical",MeshMatcapMaterial:"matcap",LineBasicMaterial:"basic",LineDashedMaterial:"dashed",PointsMaterial:"points",ShadowMaterial:"shadow",SpriteMaterial:"sprite"};function b(p){return v.add(p),p===0?"uv":`uv${p}`}function l(p,d,M,H,G){const z=H.fog,Z=G.geometry,W=p.isMeshStandardMaterial?H.environment:null,j=(p.isMeshStandardMaterial?t:n).get(p.envMap||W),V=j&&j.mapping===xn?j.image.height:null,pe=U[p.type];p.precision!==null&&(_=s.getMaxPrecision(p.precision),_!==p.precision&&console.warn("THREE.WebGLProgram.getParameters:",p.precision,"not supported, using",_,"instead."));const Se=Z.morphAttributes.position||Z.morphAttributes.normal||Z.morphAttributes.color,Le=Se!==void 0?Se.length:0;let Ge=0;Z.morphAttributes.position!==void 0&&(Ge=1),Z.morphAttributes.normal!==void 0&&(Ge=2),Z.morphAttributes.color!==void 0&&(Ge=3);let Ze,X,J,ue;if(pe){const ze=St[pe];Ze=ze.vertexShader,X=ze.fragmentShader}else Ze=p.vertexShader,X=p.fragmentShader,P.update(p),J=P.getVertexShaderID(p),ue=P.getFragmentShaderID(p);const ie=e.getRenderTarget(),Me=e.state.buffers.depth.getReversed(),Re=G.isInstancedMesh===!0,Ue=G.isBatchedMesh===!0,$e=!!p.map,ye=!!p.matcap,je=!!j,E=!!p.aoMap,ut=!!p.lightMap,De=!!p.bumpMap,we=!!p.normalMap,me=!!p.displacementMap,Ye=!!p.emissiveMap,_e=!!p.metalnessMap,u=!!p.roughnessMap,o=p.anisotropy>0,I=p.clearcoat>0,Y=p.dispersion>0,K=p.iridescence>0,k=p.sheen>0,he=p.transmission>0,re=o&&!!p.anisotropyMap,ce=I&&!!p.clearcoatMap,Ne=I&&!!p.clearcoatNormalMap,Q=I&&!!p.clearcoatRoughnessMap,le=K&&!!p.iridescenceMap,Ee=K&&!!p.iridescenceThicknessMap,Te=k&&!!p.sheenColorMap,fe=k&&!!p.sheenRoughnessMap,Ie=!!p.specularMap,be=!!p.specularColorMap,We=!!p.specularIntensityMap,x=he&&!!p.transmissionMap,te=he&&!!p.thicknessMap,B=!!p.gradientMap,q=!!p.alphaMap,oe=p.alphaTest>0,ae=!!p.alphaHash,Ce=!!p.extensions;let Qe=At;p.toneMapped&&(ie===null||ie.isXRRenderTarget===!0)&&(Qe=e.toneMapping);const ot={shaderID:pe,shaderType:p.type,shaderName:p.name,vertexShader:Ze,fragmentShader:X,defines:p.defines,customVertexShaderID:J,customFragmentShaderID:ue,isRawShaderMaterial:p.isRawShaderMaterial===!0,glslVersion:p.glslVersion,precision:_,batching:Ue,batchingColor:Ue&&G._colorsTexture!==null,instancing:Re,instancingColor:Re&&G.instanceColor!==null,instancingMorph:Re&&G.morphTexture!==null,supportsVertexTextures:m,outputColorSpace:ie===null?e.outputColorSpace:ie.isXRRenderTarget===!0?ie.texture.colorSpace:on,alphaToCoverage:!!p.alphaToCoverage,map:$e,matcap:ye,envMap:je,envMapMode:je&&j.mapping,envMapCubeUVHeight:V,aoMap:E,lightMap:ut,bumpMap:De,normalMap:we,displacementMap:m&&me,emissiveMap:Ye,normalMapObjectSpace:we&&p.normalMapType===qa,normalMapTangentSpace:we&&p.normalMapType===Ya,metalnessMap:_e,roughnessMap:u,anisotropy:o,anisotropyMap:re,clearcoat:I,clearcoatMap:ce,clearcoatNormalMap:Ne,clearcoatRoughnessMap:Q,dispersion:Y,iridescence:K,iridescenceMap:le,iridescenceThicknessMap:Ee,sheen:k,sheenColorMap:Te,sheenRoughnessMap:fe,specularMap:Ie,specularColorMap:be,specularIntensityMap:We,transmission:he,transmissionMap:x,thicknessMap:te,gradientMap:B,opaque:p.transparent===!1&&p.blending===_n&&p.alphaToCoverage===!1,alphaMap:q,alphaTest:oe,alphaHash:ae,combine:p.combine,mapUv:$e&&b(p.map.channel),aoMapUv:E&&b(p.aoMap.channel),lightMapUv:ut&&b(p.lightMap.channel),bumpMapUv:De&&b(p.bumpMap.channel),normalMapUv:we&&b(p.normalMap.channel),displacementMapUv:me&&b(p.displacementMap.channel),emissiveMapUv:Ye&&b(p.emissiveMap.channel),metalnessMapUv:_e&&b(p.metalnessMap.channel),roughnessMapUv:u&&b(p.roughnessMap.channel),anisotropyMapUv:re&&b(p.anisotropyMap.channel),clearcoatMapUv:ce&&b(p.clearcoatMap.channel),clearcoatNormalMapUv:Ne&&b(p.clearcoatNormalMap.channel),clearcoatRoughnessMapUv:Q&&b(p.clearcoatRoughnessMap.channel),iridescenceMapUv:le&&b(p.iridescenceMap.channel),iridescenceThicknessMapUv:Ee&&b(p.iridescenceThicknessMap.channel),sheenColorMapUv:Te&&b(p.sheenColorMap.channel),sheenRoughnessMapUv:fe&&b(p.sheenRoughnessMap.channel),specularMapUv:Ie&&b(p.specularMap.channel),specularColorMapUv:be&&b(p.specularColorMap.channel),specularIntensityMapUv:We&&b(p.specularIntensityMap.channel),transmissionMapUv:x&&b(p.transmissionMap.channel),thicknessMapUv:te&&b(p.thicknessMap.channel),alphaMapUv:q&&b(p.alphaMap.channel),vertexTangents:!!Z.attributes.tangent&&(we||o),vertexColors:p.vertexColors,vertexAlphas:p.vertexColors===!0&&!!Z.attributes.color&&Z.attributes.color.itemSize===4,pointsUvs:G.isPoints===!0&&!!Z.attributes.uv&&($e||q),fog:!!z,useFog:p.fog===!0,fogExp2:!!z&&z.isFogExp2,flatShading:p.flatShading===!0,sizeAttenuation:p.sizeAttenuation===!0,logarithmicDepthBuffer:T,reverseDepthBuffer:Me,skinning:G.isSkinnedMesh===!0,morphTargets:Z.morphAttributes.position!==void 0,morphNormals:Z.morphAttributes.normal!==void 0,morphColors:Z.morphAttributes.color!==void 0,morphTargetsCount:Le,morphTextureStride:Ge,numDirLights:d.directional.length,numPointLights:d.point.length,numSpotLights:d.spot.length,numSpotLightMaps:d.spotLightMap.length,numRectAreaLights:d.rectArea.length,numHemiLights:d.hemi.length,numDirLightShadows:d.directionalShadowMap.length,numPointLightShadows:d.pointShadowMap.length,numSpotLightShadows:d.spotShadowMap.length,numSpotLightShadowsWithMaps:d.numSpotLightShadowsWithMaps,numLightProbes:d.numLightProbes,numClippingPlanes:h.numPlanes,numClipIntersection:h.numIntersection,dithering:p.dithering,shadowMapEnabled:e.shadowMap.enabled&&M.length>0,shadowMapType:e.shadowMap.type,toneMapping:Qe,decodeVideoTexture:$e&&p.map.isVideoTexture===!0&&tt.getTransfer(p.map.colorSpace)===qe,decodeVideoTextureEmissive:Ye&&p.emissiveMap.isVideoTexture===!0&&tt.getTransfer(p.emissiveMap.colorSpace)===qe,premultipliedAlpha:p.premultipliedAlpha,doubleSided:p.side===mt,flipSided:p.side===gt,useDepthPacking:p.depthPacking>=0,depthPacking:p.depthPacking||0,index0AttributeName:p.index0AttributeName,extensionClipCullDistance:Ce&&p.extensions.clipCullDistance===!0&&i.has("WEBGL_clip_cull_distance"),extensionMultiDraw:(Ce&&p.extensions.multiDraw===!0||Ue)&&i.has("WEBGL_multi_draw"),rendererExtensionParallelShaderCompile:i.has("KHR_parallel_shader_compile"),customProgramCacheKey:p.customProgramCacheKey()};return ot.vertexUv1s=v.has(1),ot.vertexUv2s=v.has(2),ot.vertexUv3s=v.has(3),v.clear(),ot}function r(p){const d=[];if(p.shaderID?d.push(p.shaderID):(d.push(p.customVertexShaderID),d.push(p.customFragmentShaderID)),p.defines!==void 0)for(const M in p.defines)d.push(M),d.push(p.defines[M]);return p.isRawShaderMaterial===!1&&(y(d,p),A(d,p),d.push(e.outputColorSpace)),d.push(p.customProgramCacheKey),d.join()}function y(p,d){p.push(d.precision),p.push(d.outputColorSpace),p.push(d.envMapMode),p.push(d.envMapCubeUVHeight),p.push(d.mapUv),p.push(d.alphaMapUv),p.push(d.lightMapUv),p.push(d.aoMapUv),p.push(d.bumpMapUv),p.push(d.normalMapUv),p.push(d.displacementMapUv),p.push(d.emissiveMapUv),p.push(d.metalnessMapUv),p.push(d.roughnessMapUv),p.push(d.anisotropyMapUv),p.push(d.clearcoatMapUv),p.push(d.clearcoatNormalMapUv),p.push(d.clearcoatRoughnessMapUv),p.push(d.iridescenceMapUv),p.push(d.iridescenceThicknessMapUv),p.push(d.sheenColorMapUv),p.push(d.sheenRoughnessMapUv),p.push(d.specularMapUv),p.push(d.specularColorMapUv),p.push(d.specularIntensityMapUv),p.push(d.transmissionMapUv),p.push(d.thicknessMapUv),p.push(d.combine),p.push(d.fogExp2),p.push(d.sizeAttenuation),p.push(d.morphTargetsCount),p.push(d.morphAttributeCount),p.push(d.numDirLights),p.push(d.numPointLights),p.push(d.numSpotLights),p.push(d.numSpotLightMaps),p.push(d.numHemiLights),p.push(d.numRectAreaLights),p.push(d.numDirLightShadows),p.push(d.numPointLightShadows),p.push(d.numSpotLightShadows),p.push(d.numSpotLightShadowsWithMaps),p.push(d.numLightProbes),p.push(d.shadowMapType),p.push(d.toneMapping),p.push(d.numClippingPlanes),p.push(d.numClipIntersection),p.push(d.depthPacking)}function A(p,d){f.disableAll(),d.supportsVertexTextures&&f.enable(0),d.instancing&&f.enable(1),d.instancingColor&&f.enable(2),d.instancingMorph&&f.enable(3),d.matcap&&f.enable(4),d.envMap&&f.enable(5),d.normalMapObjectSpace&&f.enable(6),d.normalMapTangentSpace&&f.enable(7),d.clearcoat&&f.enable(8),d.iridescence&&f.enable(9),d.alphaTest&&f.enable(10),d.vertexColors&&f.enable(11),d.vertexAlphas&&f.enable(12),d.vertexUv1s&&f.enable(13),d.vertexUv2s&&f.enable(14),d.vertexUv3s&&f.enable(15),d.vertexTangents&&f.enable(16),d.anisotropy&&f.enable(17),d.alphaHash&&f.enable(18),d.batching&&f.enable(19),d.dispersion&&f.enable(20),d.batchingColor&&f.enable(21),p.push(f.mask),f.disableAll(),d.fog&&f.enable(0),d.useFog&&f.enable(1),d.flatShading&&f.enable(2),d.logarithmicDepthBuffer&&f.enable(3),d.reverseDepthBuffer&&f.enable(4),d.skinning&&f.enable(5),d.morphTargets&&f.enable(6),d.morphNormals&&f.enable(7),d.morphColors&&f.enable(8),d.premultipliedAlpha&&f.enable(9),d.shadowMapEnabled&&f.enable(10),d.doubleSided&&f.enable(11),d.flipSided&&f.enable(12),d.useDepthPacking&&f.enable(13),d.dithering&&f.enable(14),d.transmission&&f.enable(15),d.sheen&&f.enable(16),d.opaque&&f.enable(17),d.pointsUvs&&f.enable(18),d.decodeVideoTexture&&f.enable(19),d.decodeVideoTextureEmissive&&f.enable(20),d.alphaToCoverage&&f.enable(21),p.push(f.mask)}function g(p){const d=U[p.type];let M;if(d){const H=St[d];M=Xa.clone(H.uniforms)}else M=p.uniforms;return M}function w(p,d){let M;for(let H=0,G=D.length;H<G;H++){const z=D[H];if(z.cacheKey===d){M=z,++M.usedTimes;break}}return M===void 0&&(M=new Uf(e,d,p,a),D.push(M)),M}function S(p){if(--p.usedTimes===0){const d=D.indexOf(p);D[d]=D[D.length-1],D.pop(),p.destroy()}}function R(p){P.remove(p)}function N(){P.dispose()}return{getParameters:l,getProgramCacheKey:r,getUniforms:g,acquireProgram:w,releaseProgram:S,releaseShaderCache:R,programs:D,dispose:N}}function Nf(){let e=new WeakMap;function n(h){return e.has(h)}function t(h){let f=e.get(h);return f===void 0&&(f={},e.set(h,f)),f}function i(h){e.delete(h)}function s(h,f,P){e.get(h)[f]=P}function a(){e=new WeakMap}return{has:n,get:t,remove:i,update:s,dispose:a}}function Of(e,n){return e.groupOrder!==n.groupOrder?e.groupOrder-n.groupOrder:e.renderOrder!==n.renderOrder?e.renderOrder-n.renderOrder:e.material.id!==n.material.id?e.material.id-n.material.id:e.z!==n.z?e.z-n.z:e.id-n.id}function lr(e,n){return e.groupOrder!==n.groupOrder?e.groupOrder-n.groupOrder:e.renderOrder!==n.renderOrder?e.renderOrder-n.renderOrder:e.z!==n.z?n.z-e.z:e.id-n.id}function fr(){const e=[];let n=0;const t=[],i=[],s=[];function a(){n=0,t.length=0,i.length=0,s.length=0}function h(T,m,_,U,b,l){let r=e[n];return r===void 0?(r={id:T.id,object:T,geometry:m,material:_,groupOrder:U,renderOrder:T.renderOrder,z:b,group:l},e[n]=r):(r.id=T.id,r.object=T,r.geometry=m,r.material=_,r.groupOrder=U,r.renderOrder=T.renderOrder,r.z=b,r.group=l),n++,r}function f(T,m,_,U,b,l){const r=h(T,m,_,U,b,l);_.transmission>0?i.push(r):_.transparent===!0?s.push(r):t.push(r)}function P(T,m,_,U,b,l){const r=h(T,m,_,U,b,l);_.transmission>0?i.unshift(r):_.transparent===!0?s.unshift(r):t.unshift(r)}function v(T,m){t.length>1&&t.sort(T||Of),i.length>1&&i.sort(m||lr),s.length>1&&s.sort(m||lr)}function D(){for(let T=n,m=e.length;T<m;T++){const _=e[T];if(_.id===null)break;_.id=null,_.object=null,_.geometry=null,_.material=null,_.group=null}}return{opaque:t,transmissive:i,transparent:s,init:a,push:f,unshift:P,finish:D,sort:v}}function Ff(){let e=new WeakMap;function n(i,s){const a=e.get(i);let h;return a===void 0?(h=new fr,e.set(i,[h])):s>=a.length?(h=new fr,a.push(h)):h=a[s],h}function t(){e=new WeakMap}return{get:n,dispose:t}}function Bf(){const e={};return{get:function(n){if(e[n.id]!==void 0)return e[n.id];let t;switch(n.type){case"DirectionalLight":t={direction:new ke,color:new Xe};break;case"SpotLight":t={position:new ke,direction:new ke,color:new Xe,distance:0,coneCos:0,penumbraCos:0,decay:0};break;case"PointLight":t={position:new ke,color:new Xe,distance:0,decay:0};break;case"HemisphereLight":t={direction:new ke,skyColor:new Xe,groundColor:new Xe};break;case"RectAreaLight":t={color:new Xe,position:new ke,halfWidth:new ke,halfHeight:new ke};break}return e[n.id]=t,t}}}function Gf(){const e={};return{get:function(n){if(e[n.id]!==void 0)return e[n.id];let t;switch(n.type){case"DirectionalLight":t={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new nt};break;case"SpotLight":t={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new nt};break;case"PointLight":t={shadowIntensity:1,shadowBias:0,shadowNormalBias:0,shadowRadius:1,shadowMapSize:new nt,shadowCameraNear:1,shadowCameraFar:1e3};break}return e[n.id]=t,t}}}let Hf=0;function Vf(e,n){return(n.castShadow?2:0)-(e.castShadow?2:0)+(n.map?1:0)-(e.map?1:0)}function kf(e){const n=new Bf,t=Gf(),i={version:0,hash:{directionalLength:-1,pointLength:-1,spotLength:-1,rectAreaLength:-1,hemiLength:-1,numDirectionalShadows:-1,numPointShadows:-1,numSpotShadows:-1,numSpotMaps:-1,numLightProbes:-1},ambient:[0,0,0],probe:[],directional:[],directionalShadow:[],directionalShadowMap:[],directionalShadowMatrix:[],spot:[],spotLightMap:[],spotShadow:[],spotShadowMap:[],spotLightMatrix:[],rectArea:[],rectAreaLTC1:null,rectAreaLTC2:null,point:[],pointShadow:[],pointShadowMap:[],pointShadowMatrix:[],hemi:[],numSpotLightShadowsWithMaps:0,numLightProbes:0};for(let v=0;v<9;v++)i.probe.push(new ke);const s=new ke,a=new kt,h=new kt;function f(v){let D=0,T=0,m=0;for(let p=0;p<9;p++)i.probe[p].set(0,0,0);let _=0,U=0,b=0,l=0,r=0,y=0,A=0,g=0,w=0,S=0,R=0;v.sort(Vf);for(let p=0,d=v.length;p<d;p++){const M=v[p],H=M.color,G=M.intensity,z=M.distance,Z=M.shadow&&M.shadow.map?M.shadow.map.texture:null;if(M.isAmbientLight)D+=H.r*G,T+=H.g*G,m+=H.b*G;else if(M.isLightProbe){for(let W=0;W<9;W++)i.probe[W].addScaledVector(M.sh.coefficients[W],G);R++}else if(M.isDirectionalLight){const W=n.get(M);if(W.color.copy(M.color).multiplyScalar(M.intensity),M.castShadow){const j=M.shadow,V=t.get(M);V.shadowIntensity=j.intensity,V.shadowBias=j.bias,V.shadowNormalBias=j.normalBias,V.shadowRadius=j.radius,V.shadowMapSize=j.mapSize,i.directionalShadow[_]=V,i.directionalShadowMap[_]=Z,i.directionalShadowMatrix[_]=M.shadow.matrix,y++}i.directional[_]=W,_++}else if(M.isSpotLight){const W=n.get(M);W.position.setFromMatrixPosition(M.matrixWorld),W.color.copy(H).multiplyScalar(G),W.distance=z,W.coneCos=Math.cos(M.angle),W.penumbraCos=Math.cos(M.angle*(1-M.penumbra)),W.decay=M.decay,i.spot[b]=W;const j=M.shadow;if(M.map&&(i.spotLightMap[w]=M.map,w++,j.updateMatrices(M),M.castShadow&&S++),i.spotLightMatrix[b]=j.matrix,M.castShadow){const V=t.get(M);V.shadowIntensity=j.intensity,V.shadowBias=j.bias,V.shadowNormalBias=j.normalBias,V.shadowRadius=j.radius,V.shadowMapSize=j.mapSize,i.spotShadow[b]=V,i.spotShadowMap[b]=Z,g++}b++}else if(M.isRectAreaLight){const W=n.get(M);W.color.copy(H).multiplyScalar(G),W.halfWidth.set(M.width*.5,0,0),W.halfHeight.set(0,M.height*.5,0),i.rectArea[l]=W,l++}else if(M.isPointLight){const W=n.get(M);if(W.color.copy(M.color).multiplyScalar(M.intensity),W.distance=M.distance,W.decay=M.decay,M.castShadow){const j=M.shadow,V=t.get(M);V.shadowIntensity=j.intensity,V.shadowBias=j.bias,V.shadowNormalBias=j.normalBias,V.shadowRadius=j.radius,V.shadowMapSize=j.mapSize,V.shadowCameraNear=j.camera.near,V.shadowCameraFar=j.camera.far,i.pointShadow[U]=V,i.pointShadowMap[U]=Z,i.pointShadowMatrix[U]=M.shadow.matrix,A++}i.point[U]=W,U++}else if(M.isHemisphereLight){const W=n.get(M);W.skyColor.copy(M.color).multiplyScalar(G),W.groundColor.copy(M.groundColor).multiplyScalar(G),i.hemi[r]=W,r++}}l>0&&(e.has("OES_texture_float_linear")===!0?(i.rectAreaLTC1=ee.LTC_FLOAT_1,i.rectAreaLTC2=ee.LTC_FLOAT_2):(i.rectAreaLTC1=ee.LTC_HALF_1,i.rectAreaLTC2=ee.LTC_HALF_2)),i.ambient[0]=D,i.ambient[1]=T,i.ambient[2]=m;const N=i.hash;(N.directionalLength!==_||N.pointLength!==U||N.spotLength!==b||N.rectAreaLength!==l||N.hemiLength!==r||N.numDirectionalShadows!==y||N.numPointShadows!==A||N.numSpotShadows!==g||N.numSpotMaps!==w||N.numLightProbes!==R)&&(i.directional.length=_,i.spot.length=b,i.rectArea.length=l,i.point.length=U,i.hemi.length=r,i.directionalShadow.length=y,i.directionalShadowMap.length=y,i.pointShadow.length=A,i.pointShadowMap.length=A,i.spotShadow.length=g,i.spotShadowMap.length=g,i.directionalShadowMatrix.length=y,i.pointShadowMatrix.length=A,i.spotLightMatrix.length=g+w-S,i.spotLightMap.length=w,i.numSpotLightShadowsWithMaps=S,i.numLightProbes=R,N.directionalLength=_,N.pointLength=U,N.spotLength=b,N.rectAreaLength=l,N.hemiLength=r,N.numDirectionalShadows=y,N.numPointShadows=A,N.numSpotShadows=g,N.numSpotMaps=w,N.numLightProbes=R,i.version=Hf++)}function P(v,D){let T=0,m=0,_=0,U=0,b=0;const l=D.matrixWorldInverse;for(let r=0,y=v.length;r<y;r++){const A=v[r];if(A.isDirectionalLight){const g=i.directional[T];g.direction.setFromMatrixPosition(A.matrixWorld),s.setFromMatrixPosition(A.target.matrixWorld),g.direction.sub(s),g.direction.transformDirection(l),T++}else if(A.isSpotLight){const g=i.spot[_];g.position.setFromMatrixPosition(A.matrixWorld),g.position.applyMatrix4(l),g.direction.setFromMatrixPosition(A.matrixWorld),s.setFromMatrixPosition(A.target.matrixWorld),g.direction.sub(s),g.direction.transformDirection(l),_++}else if(A.isRectAreaLight){const g=i.rectArea[U];g.position.setFromMatrixPosition(A.matrixWorld),g.position.applyMatrix4(l),h.identity(),a.copy(A.matrixWorld),a.premultiply(l),h.extractRotation(a),g.halfWidth.set(A.width*.5,0,0),g.halfHeight.set(0,A.height*.5,0),g.halfWidth.applyMatrix4(h),g.halfHeight.applyMatrix4(h),U++}else if(A.isPointLight){const g=i.point[m];g.position.setFromMatrixPosition(A.matrixWorld),g.position.applyMatrix4(l),m++}else if(A.isHemisphereLight){const g=i.hemi[b];g.direction.setFromMatrixPosition(A.matrixWorld),g.direction.transformDirection(l),b++}}}return{setup:f,setupView:P,state:i}}function dr(e){const n=new kf(e),t=[],i=[];function s(D){v.camera=D,t.length=0,i.length=0}function a(D){t.push(D)}function h(D){i.push(D)}function f(){n.setup(t)}function P(D){n.setupView(t,D)}const v={lightsArray:t,shadowsArray:i,camera:null,lights:n,transmissionRenderTarget:{}};return{init:s,state:v,setupLights:f,setupLightsView:P,pushLight:a,pushShadow:h}}function zf(e){let n=new WeakMap;function t(s,a=0){const h=n.get(s);let f;return h===void 0?(f=new dr(e),n.set(s,[f])):a>=h.length?(f=new dr(e),h.push(f)):f=h[a],f}function i(){n=new WeakMap}return{get:t,dispose:i}}const Wf=`void main() {
	gl_Position = vec4( position, 1.0 );
}`,Xf=`uniform sampler2D shadow_pass;
uniform vec2 resolution;
uniform float radius;
#include <packing>
void main() {
	const float samples = float( VSM_SAMPLES );
	float mean = 0.0;
	float squared_mean = 0.0;
	float uvStride = samples <= 1.0 ? 0.0 : 2.0 / ( samples - 1.0 );
	float uvStart = samples <= 1.0 ? 0.0 : - 1.0;
	for ( float i = 0.0; i < samples; i ++ ) {
		float uvOffset = uvStart + i * uvStride;
		#ifdef HORIZONTAL_PASS
			vec2 distribution = unpackRGBATo2Half( texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( uvOffset, 0.0 ) * radius ) / resolution ) );
			mean += distribution.x;
			squared_mean += distribution.y * distribution.y + distribution.x * distribution.x;
		#else
			float depth = unpackRGBAToDepth( texture2D( shadow_pass, ( gl_FragCoord.xy + vec2( 0.0, uvOffset ) * radius ) / resolution ) );
			mean += depth;
			squared_mean += depth * depth;
		#endif
	}
	mean = mean / samples;
	squared_mean = squared_mean / samples;
	float std_dev = sqrt( squared_mean - mean * mean );
	gl_FragColor = pack2HalfToRGBA( vec2( mean, std_dev ) );
}`;function Yf(e,n,t){let i=new mr;const s=new nt,a=new nt,h=new ft,f=new Pa({depthPacking:La}),P=new Ua,v={},D=t.maxTextureSize,T={[tn]:gt,[gt]:tn,[mt]:mt},m=new yt({defines:{VSM_SAMPLES:8},uniforms:{shadow_pass:{value:null},resolution:{value:new nt},radius:{value:4}},vertexShader:Wf,fragmentShader:Xf}),_=m.clone();_.defines.HORIZONTAL_PASS=1;const U=new vr;U.setAttribute("position",new mn(new Float32Array([-1,-1,.5,3,-1,.5,-1,3,.5]),3));const b=new _t(U,m),l=this;this.enabled=!1,this.autoUpdate=!0,this.needsUpdate=!1,this.type=Er;let r=this.type;this.render=function(S,R,N){if(l.enabled===!1||l.autoUpdate===!1&&l.needsUpdate===!1||S.length===0)return;const p=e.getRenderTarget(),d=e.getActiveCubeFace(),M=e.getActiveMipmapLevel(),H=e.state;H.setBlending(wt),H.buffers.color.setClear(1,1,1,1),H.buffers.depth.setTest(!0),H.setScissorTest(!1);const G=r!==Tt&&this.type===Tt,z=r===Tt&&this.type!==Tt;for(let Z=0,W=S.length;Z<W;Z++){const j=S[Z],V=j.shadow;if(V===void 0){console.warn("THREE.WebGLShadowMap:",j,"has no shadow.");continue}if(V.autoUpdate===!1&&V.needsUpdate===!1)continue;s.copy(V.mapSize);const pe=V.getFrameExtents();if(s.multiply(pe),a.copy(V.mapSize),(s.x>D||s.y>D)&&(s.x>D&&(a.x=Math.floor(D/pe.x),s.x=a.x*pe.x,V.mapSize.x=a.x),s.y>D&&(a.y=Math.floor(D/pe.y),s.y=a.y*pe.y,V.mapSize.y=a.y)),V.map===null||G===!0||z===!0){const Le=this.type!==Tt?{minFilter:Vt,magFilter:Vt}:{};V.map!==null&&V.map.dispose(),V.map=new zt(s.x,s.y,Le),V.map.texture.name=j.name+".shadowMap",V.camera.updateProjectionMatrix()}e.setRenderTarget(V.map),e.clear();const Se=V.getViewportCount();for(let Le=0;Le<Se;Le++){const Ge=V.getViewport(Le);h.set(a.x*Ge.x,a.y*Ge.y,a.x*Ge.z,a.y*Ge.w),H.viewport(h),V.updateMatrices(j,Le),i=V.getFrustum(),g(R,N,V.camera,j,this.type)}V.isPointLightShadow!==!0&&this.type===Tt&&y(V,N),V.needsUpdate=!1}r=this.type,l.needsUpdate=!1,e.setRenderTarget(p,d,M)};function y(S,R){const N=n.update(b);m.defines.VSM_SAMPLES!==S.blurSamples&&(m.defines.VSM_SAMPLES=S.blurSamples,_.defines.VSM_SAMPLES=S.blurSamples,m.needsUpdate=!0,_.needsUpdate=!0),S.mapPass===null&&(S.mapPass=new zt(s.x,s.y)),m.uniforms.shadow_pass.value=S.map.texture,m.uniforms.resolution.value=S.mapSize,m.uniforms.radius.value=S.radius,e.setRenderTarget(S.mapPass),e.clear(),e.renderBufferDirect(R,null,N,m,b,null),_.uniforms.shadow_pass.value=S.mapPass.texture,_.uniforms.resolution.value=S.mapSize,_.uniforms.radius.value=S.radius,e.setRenderTarget(S.map),e.clear(),e.renderBufferDirect(R,null,N,_,b,null)}function A(S,R,N,p){let d=null;const M=N.isPointLight===!0?S.customDistanceMaterial:S.customDepthMaterial;if(M!==void 0)d=M;else if(d=N.isPointLight===!0?P:f,e.localClippingEnabled&&R.clipShadows===!0&&Array.isArray(R.clippingPlanes)&&R.clippingPlanes.length!==0||R.displacementMap&&R.displacementScale!==0||R.alphaMap&&R.alphaTest>0||R.map&&R.alphaTest>0){const H=d.uuid,G=R.uuid;let z=v[H];z===void 0&&(z={},v[H]=z);let Z=z[G];Z===void 0&&(Z=d.clone(),z[G]=Z,R.addEventListener("dispose",w)),d=Z}if(d.visible=R.visible,d.wireframe=R.wireframe,p===Tt?d.side=R.shadowSide!==null?R.shadowSide:R.side:d.side=R.shadowSide!==null?R.shadowSide:T[R.side],d.alphaMap=R.alphaMap,d.alphaTest=R.alphaTest,d.map=R.map,d.clipShadows=R.clipShadows,d.clippingPlanes=R.clippingPlanes,d.clipIntersection=R.clipIntersection,d.displacementMap=R.displacementMap,d.displacementScale=R.displacementScale,d.displacementBias=R.displacementBias,d.wireframeLinewidth=R.wireframeLinewidth,d.linewidth=R.linewidth,N.isPointLight===!0&&d.isMeshDistanceMaterial===!0){const H=e.properties.get(d);H.light=N}return d}function g(S,R,N,p,d){if(S.visible===!1)return;if(S.layers.test(R.layers)&&(S.isMesh||S.isLine||S.isPoints)&&(S.castShadow||S.receiveShadow&&d===Tt)&&(!S.frustumCulled||i.intersectsObject(S))){S.modelViewMatrix.multiplyMatrices(N.matrixWorldInverse,S.matrixWorld);const G=n.update(S),z=S.material;if(Array.isArray(z)){const Z=G.groups;for(let W=0,j=Z.length;W<j;W++){const V=Z[W],pe=z[V.materialIndex];if(pe&&pe.visible){const Se=A(S,pe,p,d);S.onBeforeShadow(e,S,R,N,G,Se,V),e.renderBufferDirect(N,null,G,Se,S,V),S.onAfterShadow(e,S,R,N,G,Se,V)}}}else if(z.visible){const Z=A(S,z,p,d);S.onBeforeShadow(e,S,R,N,G,Z,null),e.renderBufferDirect(N,null,G,Z,S,null),S.onAfterShadow(e,S,R,N,G,Z,null)}}const H=S.children;for(let G=0,z=H.length;G<z;G++)g(H[G],R,N,p,d)}function w(S){S.target.removeEventListener("dispose",w);for(const N in v){const p=v[N],d=S.target.uuid;d in p&&(p[d].dispose(),delete p[d])}}}const qf={[Yn]:Xn,[Wn]:Vn,[zn]:Hn,[En]:kn,[Xn]:Yn,[Vn]:Wn,[Hn]:zn,[kn]:En};function Kf(e,n){function t(){let x=!1;const te=new ft;let B=null;const q=new ft(0,0,0,0);return{setMask:function(oe){B!==oe&&!x&&(e.colorMask(oe,oe,oe,oe),B=oe)},setLocked:function(oe){x=oe},setClear:function(oe,ae,Ce,Qe,ot){ot===!0&&(oe*=Qe,ae*=Qe,Ce*=Qe),te.set(oe,ae,Ce,Qe),q.equals(te)===!1&&(e.clearColor(oe,ae,Ce,Qe),q.copy(te))},reset:function(){x=!1,B=null,q.set(-1,0,0,0)}}}function i(){let x=!1,te=!1,B=null,q=null,oe=null;return{setReversed:function(ae){if(te!==ae){const Ce=n.get("EXT_clip_control");te?Ce.clipControlEXT(Ce.LOWER_LEFT_EXT,Ce.ZERO_TO_ONE_EXT):Ce.clipControlEXT(Ce.LOWER_LEFT_EXT,Ce.NEGATIVE_ONE_TO_ONE_EXT);const Qe=oe;oe=null,this.setClear(Qe)}te=ae},getReversed:function(){return te},setTest:function(ae){ae?ie(e.DEPTH_TEST):Me(e.DEPTH_TEST)},setMask:function(ae){B!==ae&&!x&&(e.depthMask(ae),B=ae)},setFunc:function(ae){if(te&&(ae=qf[ae]),q!==ae){switch(ae){case Yn:e.depthFunc(e.NEVER);break;case Xn:e.depthFunc(e.ALWAYS);break;case Wn:e.depthFunc(e.LESS);break;case En:e.depthFunc(e.LEQUAL);break;case zn:e.depthFunc(e.EQUAL);break;case kn:e.depthFunc(e.GEQUAL);break;case Vn:e.depthFunc(e.GREATER);break;case Hn:e.depthFunc(e.NOTEQUAL);break;default:e.depthFunc(e.LEQUAL)}q=ae}},setLocked:function(ae){x=ae},setClear:function(ae){oe!==ae&&(te&&(ae=1-ae),e.clearDepth(ae),oe=ae)},reset:function(){x=!1,B=null,q=null,oe=null,te=!1}}}function s(){let x=!1,te=null,B=null,q=null,oe=null,ae=null,Ce=null,Qe=null,ot=null;return{setTest:function(ze){x||(ze?ie(e.STENCIL_TEST):Me(e.STENCIL_TEST))},setMask:function(ze){te!==ze&&!x&&(e.stencilMask(ze),te=ze)},setFunc:function(ze,vt,Mt){(B!==ze||q!==vt||oe!==Mt)&&(e.stencilFunc(ze,vt,Mt),B=ze,q=vt,oe=Mt)},setOp:function(ze,vt,Mt){(ae!==ze||Ce!==vt||Qe!==Mt)&&(e.stencilOp(ze,vt,Mt),ae=ze,Ce=vt,Qe=Mt)},setLocked:function(ze){x=ze},setClear:function(ze){ot!==ze&&(e.clearStencil(ze),ot=ze)},reset:function(){x=!1,te=null,B=null,q=null,oe=null,ae=null,Ce=null,Qe=null,ot=null}}}const a=new t,h=new i,f=new s,P=new WeakMap,v=new WeakMap;let D={},T={},m=new WeakMap,_=[],U=null,b=!1,l=null,r=null,y=null,A=null,g=null,w=null,S=null,R=new Xe(0,0,0),N=0,p=!1,d=null,M=null,H=null,G=null,z=null;const Z=e.getParameter(e.MAX_COMBINED_TEXTURE_IMAGE_UNITS);let W=!1,j=0;const V=e.getParameter(e.VERSION);V.indexOf("WebGL")!==-1?(j=parseFloat(/^WebGL (\d)/.exec(V)[1]),W=j>=1):V.indexOf("OpenGL ES")!==-1&&(j=parseFloat(/^OpenGL ES (\d)/.exec(V)[1]),W=j>=2);let pe=null,Se={};const Le=e.getParameter(e.SCISSOR_BOX),Ge=e.getParameter(e.VIEWPORT),Ze=new ft().fromArray(Le),X=new ft().fromArray(Ge);function J(x,te,B,q){const oe=new Uint8Array(4),ae=e.createTexture();e.bindTexture(x,ae),e.texParameteri(x,e.TEXTURE_MIN_FILTER,e.NEAREST),e.texParameteri(x,e.TEXTURE_MAG_FILTER,e.NEAREST);for(let Ce=0;Ce<B;Ce++)x===e.TEXTURE_3D||x===e.TEXTURE_2D_ARRAY?e.texImage3D(te,0,e.RGBA,1,1,q,0,e.RGBA,e.UNSIGNED_BYTE,oe):e.texImage2D(te+Ce,0,e.RGBA,1,1,0,e.RGBA,e.UNSIGNED_BYTE,oe);return ae}const ue={};ue[e.TEXTURE_2D]=J(e.TEXTURE_2D,e.TEXTURE_2D,1),ue[e.TEXTURE_CUBE_MAP]=J(e.TEXTURE_CUBE_MAP,e.TEXTURE_CUBE_MAP_POSITIVE_X,6),ue[e.TEXTURE_2D_ARRAY]=J(e.TEXTURE_2D_ARRAY,e.TEXTURE_2D_ARRAY,1,1),ue[e.TEXTURE_3D]=J(e.TEXTURE_3D,e.TEXTURE_3D,1,1),a.setClear(0,0,0,1),h.setClear(1),f.setClear(0),ie(e.DEPTH_TEST),h.setFunc(En),De(!1),we(wi),ie(e.CULL_FACE),E(wt);function ie(x){D[x]!==!0&&(e.enable(x),D[x]=!0)}function Me(x){D[x]!==!1&&(e.disable(x),D[x]=!1)}function Re(x,te){return T[x]!==te?(e.bindFramebuffer(x,te),T[x]=te,x===e.DRAW_FRAMEBUFFER&&(T[e.FRAMEBUFFER]=te),x===e.FRAMEBUFFER&&(T[e.DRAW_FRAMEBUFFER]=te),!0):!1}function Ue(x,te){let B=_,q=!1;if(x){B=m.get(te),B===void 0&&(B=[],m.set(te,B));const oe=x.textures;if(B.length!==oe.length||B[0]!==e.COLOR_ATTACHMENT0){for(let ae=0,Ce=oe.length;ae<Ce;ae++)B[ae]=e.COLOR_ATTACHMENT0+ae;B.length=oe.length,q=!0}}else B[0]!==e.BACK&&(B[0]=e.BACK,q=!0);q&&e.drawBuffers(B)}function $e(x){return U!==x?(e.useProgram(x),U=x,!0):!1}const ye={[qt]:e.FUNC_ADD,[ea]:e.FUNC_SUBTRACT,[jr]:e.FUNC_REVERSE_SUBTRACT};ye[po]=e.MIN,ye[ho]=e.MAX;const je={[ma]:e.ZERO,[ha]:e.ONE,[pa]:e.SRC_COLOR,[ua]:e.SRC_ALPHA,[da]:e.SRC_ALPHA_SATURATE,[fa]:e.DST_COLOR,[la]:e.DST_ALPHA,[ca]:e.ONE_MINUS_SRC_COLOR,[sa]:e.ONE_MINUS_SRC_ALPHA,[oa]:e.ONE_MINUS_DST_COLOR,[aa]:e.ONE_MINUS_DST_ALPHA,[ra]:e.CONSTANT_COLOR,[ia]:e.ONE_MINUS_CONSTANT_COLOR,[na]:e.CONSTANT_ALPHA,[ta]:e.ONE_MINUS_CONSTANT_ALPHA};function E(x,te,B,q,oe,ae,Ce,Qe,ot,ze){if(x===wt){b===!0&&(Me(e.BLEND),b=!1);return}if(b===!1&&(ie(e.BLEND),b=!0),x!==za){if(x!==l||ze!==p){if((r!==qt||g!==qt)&&(e.blendEquation(e.FUNC_ADD),r=qt,g=qt),ze)switch(x){case _n:e.blendFuncSeparate(e.ONE,e.ONE_MINUS_SRC_ALPHA,e.ONE,e.ONE_MINUS_SRC_ALPHA);break;case Ni:e.blendFunc(e.ONE,e.ONE);break;case yi:e.blendFuncSeparate(e.ZERO,e.ONE_MINUS_SRC_COLOR,e.ZERO,e.ONE);break;case Ii:e.blendFuncSeparate(e.ZERO,e.SRC_COLOR,e.ZERO,e.SRC_ALPHA);break;default:console.error("THREE.WebGLState: Invalid blending: ",x);break}else switch(x){case _n:e.blendFuncSeparate(e.SRC_ALPHA,e.ONE_MINUS_SRC_ALPHA,e.ONE,e.ONE_MINUS_SRC_ALPHA);break;case Ni:e.blendFunc(e.SRC_ALPHA,e.ONE);break;case yi:e.blendFuncSeparate(e.ZERO,e.ONE_MINUS_SRC_COLOR,e.ZERO,e.ONE);break;case Ii:e.blendFunc(e.ZERO,e.SRC_COLOR);break;default:console.error("THREE.WebGLState: Invalid blending: ",x);break}y=null,A=null,w=null,S=null,R.set(0,0,0),N=0,l=x,p=ze}return}oe=oe||te,ae=ae||B,Ce=Ce||q,(te!==r||oe!==g)&&(e.blendEquationSeparate(ye[te],ye[oe]),r=te,g=oe),(B!==y||q!==A||ae!==w||Ce!==S)&&(e.blendFuncSeparate(je[B],je[q],je[ae],je[Ce]),y=B,A=q,w=ae,S=Ce),(Qe.equals(R)===!1||ot!==N)&&(e.blendColor(Qe.r,Qe.g,Qe.b,ot),R.copy(Qe),N=ot),l=x,p=!1}function ut(x,te){x.side===mt?Me(e.CULL_FACE):ie(e.CULL_FACE);let B=x.side===gt;te&&(B=!B),De(B),x.blending===_n&&x.transparent===!1?E(wt):E(x.blending,x.blendEquation,x.blendSrc,x.blendDst,x.blendEquationAlpha,x.blendSrcAlpha,x.blendDstAlpha,x.blendColor,x.blendAlpha,x.premultipliedAlpha),h.setFunc(x.depthFunc),h.setTest(x.depthTest),h.setMask(x.depthWrite),a.setMask(x.colorWrite);const q=x.stencilWrite;f.setTest(q),q&&(f.setMask(x.stencilWriteMask),f.setFunc(x.stencilFunc,x.stencilRef,x.stencilFuncMask),f.setOp(x.stencilFail,x.stencilZFail,x.stencilZPass)),Ye(x.polygonOffset,x.polygonOffsetFactor,x.polygonOffsetUnits),x.alphaToCoverage===!0?ie(e.SAMPLE_ALPHA_TO_COVERAGE):Me(e.SAMPLE_ALPHA_TO_COVERAGE)}function De(x){d!==x&&(x?e.frontFace(e.CW):e.frontFace(e.CCW),d=x)}function we(x){x!==Va?(ie(e.CULL_FACE),x!==M&&(x===wi?e.cullFace(e.BACK):x===ka?e.cullFace(e.FRONT):e.cullFace(e.FRONT_AND_BACK))):Me(e.CULL_FACE),M=x}function me(x){x!==H&&(W&&e.lineWidth(x),H=x)}function Ye(x,te,B){x?(ie(e.POLYGON_OFFSET_FILL),(G!==te||z!==B)&&(e.polygonOffset(te,B),G=te,z=B)):Me(e.POLYGON_OFFSET_FILL)}function _e(x){x?ie(e.SCISSOR_TEST):Me(e.SCISSOR_TEST)}function u(x){x===void 0&&(x=e.TEXTURE0+Z-1),pe!==x&&(e.activeTexture(x),pe=x)}function o(x,te,B){B===void 0&&(pe===null?B=e.TEXTURE0+Z-1:B=pe);let q=Se[B];q===void 0&&(q={type:void 0,texture:void 0},Se[B]=q),(q.type!==x||q.texture!==te)&&(pe!==B&&(e.activeTexture(B),pe=B),e.bindTexture(x,te||ue[x]),q.type=x,q.texture=te)}function I(){const x=Se[pe];x!==void 0&&x.type!==void 0&&(e.bindTexture(x.type,null),x.type=void 0,x.texture=void 0)}function Y(){try{e.compressedTexImage2D.apply(e,arguments)}catch(x){console.error("THREE.WebGLState:",x)}}function K(){try{e.compressedTexImage3D.apply(e,arguments)}catch(x){console.error("THREE.WebGLState:",x)}}function k(){try{e.texSubImage2D.apply(e,arguments)}catch(x){console.error("THREE.WebGLState:",x)}}function he(){try{e.texSubImage3D.apply(e,arguments)}catch(x){console.error("THREE.WebGLState:",x)}}function re(){try{e.compressedTexSubImage2D.apply(e,arguments)}catch(x){console.error("THREE.WebGLState:",x)}}function ce(){try{e.compressedTexSubImage3D.apply(e,arguments)}catch(x){console.error("THREE.WebGLState:",x)}}function Ne(){try{e.texStorage2D.apply(e,arguments)}catch(x){console.error("THREE.WebGLState:",x)}}function Q(){try{e.texStorage3D.apply(e,arguments)}catch(x){console.error("THREE.WebGLState:",x)}}function le(){try{e.texImage2D.apply(e,arguments)}catch(x){console.error("THREE.WebGLState:",x)}}function Ee(){try{e.texImage3D.apply(e,arguments)}catch(x){console.error("THREE.WebGLState:",x)}}function Te(x){Ze.equals(x)===!1&&(e.scissor(x.x,x.y,x.z,x.w),Ze.copy(x))}function fe(x){X.equals(x)===!1&&(e.viewport(x.x,x.y,x.z,x.w),X.copy(x))}function Ie(x,te){let B=v.get(te);B===void 0&&(B=new WeakMap,v.set(te,B));let q=B.get(x);q===void 0&&(q=e.getUniformBlockIndex(te,x.name),B.set(x,q))}function be(x,te){const q=v.get(te).get(x);P.get(te)!==q&&(e.uniformBlockBinding(te,q,x.__bindingPointIndex),P.set(te,q))}function We(){e.disable(e.BLEND),e.disable(e.CULL_FACE),e.disable(e.DEPTH_TEST),e.disable(e.POLYGON_OFFSET_FILL),e.disable(e.SCISSOR_TEST),e.disable(e.STENCIL_TEST),e.disable(e.SAMPLE_ALPHA_TO_COVERAGE),e.blendEquation(e.FUNC_ADD),e.blendFunc(e.ONE,e.ZERO),e.blendFuncSeparate(e.ONE,e.ZERO,e.ONE,e.ZERO),e.blendColor(0,0,0,0),e.colorMask(!0,!0,!0,!0),e.clearColor(0,0,0,0),e.depthMask(!0),e.depthFunc(e.LESS),h.setReversed(!1),e.clearDepth(1),e.stencilMask(4294967295),e.stencilFunc(e.ALWAYS,0,4294967295),e.stencilOp(e.KEEP,e.KEEP,e.KEEP),e.clearStencil(0),e.cullFace(e.BACK),e.frontFace(e.CCW),e.polygonOffset(0,0),e.activeTexture(e.TEXTURE0),e.bindFramebuffer(e.FRAMEBUFFER,null),e.bindFramebuffer(e.DRAW_FRAMEBUFFER,null),e.bindFramebuffer(e.READ_FRAMEBUFFER,null),e.useProgram(null),e.lineWidth(1),e.scissor(0,0,e.canvas.width,e.canvas.height),e.viewport(0,0,e.canvas.width,e.canvas.height),D={},pe=null,Se={},T={},m=new WeakMap,_=[],U=null,b=!1,l=null,r=null,y=null,A=null,g=null,w=null,S=null,R=new Xe(0,0,0),N=0,p=!1,d=null,M=null,H=null,G=null,z=null,Ze.set(0,0,e.canvas.width,e.canvas.height),X.set(0,0,e.canvas.width,e.canvas.height),a.reset(),h.reset(),f.reset()}return{buffers:{color:a,depth:h,stencil:f},enable:ie,disable:Me,bindFramebuffer:Re,drawBuffers:Ue,useProgram:$e,setBlending:E,setMaterial:ut,setFlipSided:De,setCullFace:we,setLineWidth:me,setPolygonOffset:Ye,setScissorTest:_e,activeTexture:u,bindTexture:o,unbindTexture:I,compressedTexImage2D:Y,compressedTexImage3D:K,texImage2D:le,texImage3D:Ee,updateUBOMapping:Ie,uniformBlockBinding:be,texStorage2D:Ne,texStorage3D:Q,texSubImage2D:k,texSubImage3D:he,compressedTexSubImage2D:re,compressedTexSubImage3D:ce,scissor:Te,viewport:fe,reset:We}}function $f(e,n,t,i,s,a,h){const f=n.has("WEBGL_multisampled_render_to_texture")?n.get("WEBGL_multisampled_render_to_texture"):null,P=typeof navigator>"u"?!1:/OculusBrowser/g.test(navigator.userAgent),v=new nt,D=new WeakMap;let T;const m=new WeakMap;let _=!1;try{_=typeof OffscreenCanvas<"u"&&new OffscreenCanvas(1,1).getContext("2d")!==null}catch{}function U(u,o){return _?new OffscreenCanvas(u,o):co("canvas")}function b(u,o,I){let Y=1;const K=_e(u);if((K.width>I||K.height>I)&&(Y=I/Math.max(K.width,K.height)),Y<1)if(typeof HTMLImageElement<"u"&&u instanceof HTMLImageElement||typeof HTMLCanvasElement<"u"&&u instanceof HTMLCanvasElement||typeof ImageBitmap<"u"&&u instanceof ImageBitmap||typeof VideoFrame<"u"&&u instanceof VideoFrame){const k=Math.floor(Y*K.width),he=Math.floor(Y*K.height);T===void 0&&(T=U(k,he));const re=o?U(k,he):T;return re.width=k,re.height=he,re.getContext("2d").drawImage(u,0,0,k,he),console.warn("THREE.WebGLRenderer: Texture has been resized from ("+K.width+"x"+K.height+") to ("+k+"x"+he+")."),re}else return"data"in u&&console.warn("THREE.WebGLRenderer: Image in DataTexture is too big ("+K.width+"x"+K.height+")."),u;return u}function l(u){return u.generateMipmaps}function r(u){e.generateMipmap(u)}function y(u){return u.isWebGLCubeRenderTarget?e.TEXTURE_CUBE_MAP:u.isWebGL3DRenderTarget?e.TEXTURE_3D:u.isWebGLArrayRenderTarget||u.isCompressedArrayTexture?e.TEXTURE_2D_ARRAY:e.TEXTURE_2D}function A(u,o,I,Y,K=!1){if(u!==null){if(e[u]!==void 0)return e[u];console.warn("THREE.WebGLRenderer: Attempt to use non-existing WebGL internal format '"+u+"'")}let k=o;if(o===e.RED&&(I===e.FLOAT&&(k=e.R32F),I===e.HALF_FLOAT&&(k=e.R16F),I===e.UNSIGNED_BYTE&&(k=e.R8)),o===e.RED_INTEGER&&(I===e.UNSIGNED_BYTE&&(k=e.R8UI),I===e.UNSIGNED_SHORT&&(k=e.R16UI),I===e.UNSIGNED_INT&&(k=e.R32UI),I===e.BYTE&&(k=e.R8I),I===e.SHORT&&(k=e.R16I),I===e.INT&&(k=e.R32I)),o===e.RG&&(I===e.FLOAT&&(k=e.RG32F),I===e.HALF_FLOAT&&(k=e.RG16F),I===e.UNSIGNED_BYTE&&(k=e.RG8)),o===e.RG_INTEGER&&(I===e.UNSIGNED_BYTE&&(k=e.RG8UI),I===e.UNSIGNED_SHORT&&(k=e.RG16UI),I===e.UNSIGNED_INT&&(k=e.RG32UI),I===e.BYTE&&(k=e.RG8I),I===e.SHORT&&(k=e.RG16I),I===e.INT&&(k=e.RG32I)),o===e.RGB_INTEGER&&(I===e.UNSIGNED_BYTE&&(k=e.RGB8UI),I===e.UNSIGNED_SHORT&&(k=e.RGB16UI),I===e.UNSIGNED_INT&&(k=e.RGB32UI),I===e.BYTE&&(k=e.RGB8I),I===e.SHORT&&(k=e.RGB16I),I===e.INT&&(k=e.RGB32I)),o===e.RGBA_INTEGER&&(I===e.UNSIGNED_BYTE&&(k=e.RGBA8UI),I===e.UNSIGNED_SHORT&&(k=e.RGBA16UI),I===e.UNSIGNED_INT&&(k=e.RGBA32UI),I===e.BYTE&&(k=e.RGBA8I),I===e.SHORT&&(k=e.RGBA16I),I===e.INT&&(k=e.RGBA32I)),o===e.RGB&&I===e.UNSIGNED_INT_5_9_9_9_REV&&(k=e.RGB9_E5),o===e.RGBA){const he=K?Dr:tt.getTransfer(Y);I===e.FLOAT&&(k=e.RGBA32F),I===e.HALF_FLOAT&&(k=e.RGBA16F),I===e.UNSIGNED_BYTE&&(k=he===qe?e.SRGB8_ALPHA8:e.RGBA8),I===e.UNSIGNED_SHORT_4_4_4_4&&(k=e.RGBA4),I===e.UNSIGNED_SHORT_5_5_5_1&&(k=e.RGB5_A1)}return(k===e.R16F||k===e.R32F||k===e.RG16F||k===e.RG32F||k===e.RGBA16F||k===e.RGBA32F)&&n.get("EXT_color_buffer_float"),k}function g(u,o){let I;return u?o===null||o===rn||o===nn?I=e.DEPTH24_STENCIL8:o===Dt?I=e.DEPTH32F_STENCIL8:o===Sn&&(I=e.DEPTH24_STENCIL8,console.warn("DepthTexture: 16 bit depth attachment is not supported with stencil. Using 24-bit attachment.")):o===null||o===rn||o===nn?I=e.DEPTH_COMPONENT24:o===Dt?I=e.DEPTH_COMPONENT32F:o===Sn&&(I=e.DEPTH_COMPONENT16),I}function w(u,o){return l(u)===!0||u.isFramebufferTexture&&u.minFilter!==Vt&&u.minFilter!==Gt?Math.log2(Math.max(o.width,o.height))+1:u.mipmaps!==void 0&&u.mipmaps.length>0?u.mipmaps.length:u.isCompressedTexture&&Array.isArray(u.image)?o.mipmaps.length:1}function S(u){const o=u.target;o.removeEventListener("dispose",S),N(o),o.isVideoTexture&&D.delete(o)}function R(u){const o=u.target;o.removeEventListener("dispose",R),d(o)}function N(u){const o=i.get(u);if(o.__webglInit===void 0)return;const I=u.source,Y=m.get(I);if(Y){const K=Y[o.__cacheKey];K.usedTimes--,K.usedTimes===0&&p(u),Object.keys(Y).length===0&&m.delete(I)}i.remove(u)}function p(u){const o=i.get(u);e.deleteTexture(o.__webglTexture);const I=u.source,Y=m.get(I);delete Y[o.__cacheKey],h.memory.textures--}function d(u){const o=i.get(u);if(u.depthTexture&&(u.depthTexture.dispose(),i.remove(u.depthTexture)),u.isWebGLCubeRenderTarget)for(let Y=0;Y<6;Y++){if(Array.isArray(o.__webglFramebuffer[Y]))for(let K=0;K<o.__webglFramebuffer[Y].length;K++)e.deleteFramebuffer(o.__webglFramebuffer[Y][K]);else e.deleteFramebuffer(o.__webglFramebuffer[Y]);o.__webglDepthbuffer&&e.deleteRenderbuffer(o.__webglDepthbuffer[Y])}else{if(Array.isArray(o.__webglFramebuffer))for(let Y=0;Y<o.__webglFramebuffer.length;Y++)e.deleteFramebuffer(o.__webglFramebuffer[Y]);else e.deleteFramebuffer(o.__webglFramebuffer);if(o.__webglDepthbuffer&&e.deleteRenderbuffer(o.__webglDepthbuffer),o.__webglMultisampledFramebuffer&&e.deleteFramebuffer(o.__webglMultisampledFramebuffer),o.__webglColorRenderbuffer)for(let Y=0;Y<o.__webglColorRenderbuffer.length;Y++)o.__webglColorRenderbuffer[Y]&&e.deleteRenderbuffer(o.__webglColorRenderbuffer[Y]);o.__webglDepthRenderbuffer&&e.deleteRenderbuffer(o.__webglDepthRenderbuffer)}const I=u.textures;for(let Y=0,K=I.length;Y<K;Y++){const k=i.get(I[Y]);k.__webglTexture&&(e.deleteTexture(k.__webglTexture),h.memory.textures--),i.remove(I[Y])}i.remove(u)}let M=0;function H(){M=0}function G(){const u=M;return u>=s.maxTextures&&console.warn("THREE.WebGLTextures: Trying to use "+u+" texture units while this GPU supports only "+s.maxTextures),M+=1,u}function z(u){const o=[];return o.push(u.wrapS),o.push(u.wrapT),o.push(u.wrapR||0),o.push(u.magFilter),o.push(u.minFilter),o.push(u.anisotropy),o.push(u.internalFormat),o.push(u.format),o.push(u.type),o.push(u.generateMipmaps),o.push(u.premultiplyAlpha),o.push(u.flipY),o.push(u.unpackAlignment),o.push(u.colorSpace),o.join()}function Z(u,o){const I=i.get(u);if(u.isVideoTexture&&me(u),u.isRenderTargetTexture===!1&&u.version>0&&I.__version!==u.version){const Y=u.image;if(Y===null)console.warn("THREE.WebGLRenderer: Texture marked for update but no image data found.");else if(Y.complete===!1)console.warn("THREE.WebGLRenderer: Texture marked for update but image is incomplete");else{X(I,u,o);return}}t.bindTexture(e.TEXTURE_2D,I.__webglTexture,e.TEXTURE0+o)}function W(u,o){const I=i.get(u);if(u.version>0&&I.__version!==u.version){X(I,u,o);return}t.bindTexture(e.TEXTURE_2D_ARRAY,I.__webglTexture,e.TEXTURE0+o)}function j(u,o){const I=i.get(u);if(u.version>0&&I.__version!==u.version){X(I,u,o);return}t.bindTexture(e.TEXTURE_3D,I.__webglTexture,e.TEXTURE0+o)}function V(u,o){const I=i.get(u);if(u.version>0&&I.__version!==u.version){J(I,u,o);return}t.bindTexture(e.TEXTURE_CUBE_MAP,I.__webglTexture,e.TEXTURE0+o)}const pe={[va]:e.REPEAT,[ga]:e.CLAMP_TO_EDGE,[_a]:e.MIRRORED_REPEAT},Se={[Vt]:e.NEAREST,[Ea]:e.NEAREST_MIPMAP_NEAREST,[ln]:e.NEAREST_MIPMAP_LINEAR,[Gt]:e.LINEAR,[bn]:e.LINEAR_MIPMAP_NEAREST,[Jt]:e.LINEAR_MIPMAP_LINEAR},Le={[Ca]:e.NEVER,[Ra]:e.ALWAYS,[Aa]:e.LESS,[gr]:e.LEQUAL,[xa]:e.EQUAL,[Ta]:e.GEQUAL,[Ma]:e.GREATER,[Sa]:e.NOTEQUAL};function Ge(u,o){if(o.type===Dt&&n.has("OES_texture_float_linear")===!1&&(o.magFilter===Gt||o.magFilter===bn||o.magFilter===ln||o.magFilter===Jt||o.minFilter===Gt||o.minFilter===bn||o.minFilter===ln||o.minFilter===Jt)&&console.warn("THREE.WebGLRenderer: Unable to use linear filtering with floating point textures. OES_texture_float_linear not supported on this device."),e.texParameteri(u,e.TEXTURE_WRAP_S,pe[o.wrapS]),e.texParameteri(u,e.TEXTURE_WRAP_T,pe[o.wrapT]),(u===e.TEXTURE_3D||u===e.TEXTURE_2D_ARRAY)&&e.texParameteri(u,e.TEXTURE_WRAP_R,pe[o.wrapR]),e.texParameteri(u,e.TEXTURE_MAG_FILTER,Se[o.magFilter]),e.texParameteri(u,e.TEXTURE_MIN_FILTER,Se[o.minFilter]),o.compareFunction&&(e.texParameteri(u,e.TEXTURE_COMPARE_MODE,e.COMPARE_REF_TO_TEXTURE),e.texParameteri(u,e.TEXTURE_COMPARE_FUNC,Le[o.compareFunction])),n.has("EXT_texture_filter_anisotropic")===!0){if(o.magFilter===Vt||o.minFilter!==ln&&o.minFilter!==Jt||o.type===Dt&&n.has("OES_texture_float_linear")===!1)return;if(o.anisotropy>1||i.get(o).__currentAnisotropy){const I=n.get("EXT_texture_filter_anisotropic");e.texParameterf(u,I.TEXTURE_MAX_ANISOTROPY_EXT,Math.min(o.anisotropy,s.getMaxAnisotropy())),i.get(o).__currentAnisotropy=o.anisotropy}}}function Ze(u,o){let I=!1;u.__webglInit===void 0&&(u.__webglInit=!0,o.addEventListener("dispose",S));const Y=o.source;let K=m.get(Y);K===void 0&&(K={},m.set(Y,K));const k=z(o);if(k!==u.__cacheKey){K[k]===void 0&&(K[k]={texture:e.createTexture(),usedTimes:0},h.memory.textures++,I=!0),K[k].usedTimes++;const he=K[u.__cacheKey];he!==void 0&&(K[u.__cacheKey].usedTimes--,he.usedTimes===0&&p(o)),u.__cacheKey=k,u.__webglTexture=K[k].texture}return I}function X(u,o,I){let Y=e.TEXTURE_2D;(o.isDataArrayTexture||o.isCompressedArrayTexture)&&(Y=e.TEXTURE_2D_ARRAY),o.isData3DTexture&&(Y=e.TEXTURE_3D);const K=Ze(u,o),k=o.source;t.bindTexture(Y,u.__webglTexture,e.TEXTURE0+I);const he=i.get(k);if(k.version!==he.__version||K===!0){t.activeTexture(e.TEXTURE0+I);const re=tt.getPrimaries(tt.workingColorSpace),ce=o.colorSpace===Bt?null:tt.getPrimaries(o.colorSpace),Ne=o.colorSpace===Bt||re===ce?e.NONE:e.BROWSER_DEFAULT_WEBGL;e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,o.flipY),e.pixelStorei(e.UNPACK_PREMULTIPLY_ALPHA_WEBGL,o.premultiplyAlpha),e.pixelStorei(e.UNPACK_ALIGNMENT,o.unpackAlignment),e.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,Ne);let Q=b(o.image,!1,s.maxTextureSize);Q=Ye(o,Q);const le=a.convert(o.format,o.colorSpace),Ee=a.convert(o.type);let Te=A(o.internalFormat,le,Ee,o.colorSpace,o.isVideoTexture);Ge(Y,o);let fe;const Ie=o.mipmaps,be=o.isVideoTexture!==!0,We=he.__version===void 0||K===!0,x=k.dataReady,te=w(o,Q);if(o.isDepthTexture)Te=g(o.format===vn,o.type),We&&(be?t.texStorage2D(e.TEXTURE_2D,1,Te,Q.width,Q.height):t.texImage2D(e.TEXTURE_2D,0,Te,Q.width,Q.height,0,le,Ee,null));else if(o.isDataTexture)if(Ie.length>0){be&&We&&t.texStorage2D(e.TEXTURE_2D,te,Te,Ie[0].width,Ie[0].height);for(let B=0,q=Ie.length;B<q;B++)fe=Ie[B],be?x&&t.texSubImage2D(e.TEXTURE_2D,B,0,0,fe.width,fe.height,le,Ee,fe.data):t.texImage2D(e.TEXTURE_2D,B,Te,fe.width,fe.height,0,le,Ee,fe.data);o.generateMipmaps=!1}else be?(We&&t.texStorage2D(e.TEXTURE_2D,te,Te,Q.width,Q.height),x&&t.texSubImage2D(e.TEXTURE_2D,0,0,0,Q.width,Q.height,le,Ee,Q.data)):t.texImage2D(e.TEXTURE_2D,0,Te,Q.width,Q.height,0,le,Ee,Q.data);else if(o.isCompressedTexture)if(o.isCompressedArrayTexture){be&&We&&t.texStorage3D(e.TEXTURE_2D_ARRAY,te,Te,Ie[0].width,Ie[0].height,Q.depth);for(let B=0,q=Ie.length;B<q;B++)if(fe=Ie[B],o.format!==xt)if(le!==null)if(be){if(x)if(o.layerUpdates.size>0){const oe=Fi(fe.width,fe.height,o.format,o.type);for(const ae of o.layerUpdates){const Ce=fe.data.subarray(ae*oe/fe.data.BYTES_PER_ELEMENT,(ae+1)*oe/fe.data.BYTES_PER_ELEMENT);t.compressedTexSubImage3D(e.TEXTURE_2D_ARRAY,B,0,0,ae,fe.width,fe.height,1,le,Ce)}o.clearLayerUpdates()}else t.compressedTexSubImage3D(e.TEXTURE_2D_ARRAY,B,0,0,0,fe.width,fe.height,Q.depth,le,fe.data)}else t.compressedTexImage3D(e.TEXTURE_2D_ARRAY,B,Te,fe.width,fe.height,Q.depth,0,fe.data,0,0);else console.warn("THREE.WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()");else be?x&&t.texSubImage3D(e.TEXTURE_2D_ARRAY,B,0,0,0,fe.width,fe.height,Q.depth,le,Ee,fe.data):t.texImage3D(e.TEXTURE_2D_ARRAY,B,Te,fe.width,fe.height,Q.depth,0,le,Ee,fe.data)}else{be&&We&&t.texStorage2D(e.TEXTURE_2D,te,Te,Ie[0].width,Ie[0].height);for(let B=0,q=Ie.length;B<q;B++)fe=Ie[B],o.format!==xt?le!==null?be?x&&t.compressedTexSubImage2D(e.TEXTURE_2D,B,0,0,fe.width,fe.height,le,fe.data):t.compressedTexImage2D(e.TEXTURE_2D,B,Te,fe.width,fe.height,0,fe.data):console.warn("THREE.WebGLRenderer: Attempt to load unsupported compressed texture format in .uploadTexture()"):be?x&&t.texSubImage2D(e.TEXTURE_2D,B,0,0,fe.width,fe.height,le,Ee,fe.data):t.texImage2D(e.TEXTURE_2D,B,Te,fe.width,fe.height,0,le,Ee,fe.data)}else if(o.isDataArrayTexture)if(be){if(We&&t.texStorage3D(e.TEXTURE_2D_ARRAY,te,Te,Q.width,Q.height,Q.depth),x)if(o.layerUpdates.size>0){const B=Fi(Q.width,Q.height,o.format,o.type);for(const q of o.layerUpdates){const oe=Q.data.subarray(q*B/Q.data.BYTES_PER_ELEMENT,(q+1)*B/Q.data.BYTES_PER_ELEMENT);t.texSubImage3D(e.TEXTURE_2D_ARRAY,0,0,0,q,Q.width,Q.height,1,le,Ee,oe)}o.clearLayerUpdates()}else t.texSubImage3D(e.TEXTURE_2D_ARRAY,0,0,0,0,Q.width,Q.height,Q.depth,le,Ee,Q.data)}else t.texImage3D(e.TEXTURE_2D_ARRAY,0,Te,Q.width,Q.height,Q.depth,0,le,Ee,Q.data);else if(o.isData3DTexture)be?(We&&t.texStorage3D(e.TEXTURE_3D,te,Te,Q.width,Q.height,Q.depth),x&&t.texSubImage3D(e.TEXTURE_3D,0,0,0,0,Q.width,Q.height,Q.depth,le,Ee,Q.data)):t.texImage3D(e.TEXTURE_3D,0,Te,Q.width,Q.height,Q.depth,0,le,Ee,Q.data);else if(o.isFramebufferTexture){if(We)if(be)t.texStorage2D(e.TEXTURE_2D,te,Te,Q.width,Q.height);else{let B=Q.width,q=Q.height;for(let oe=0;oe<te;oe++)t.texImage2D(e.TEXTURE_2D,oe,Te,B,q,0,le,Ee,null),B>>=1,q>>=1}}else if(Ie.length>0){if(be&&We){const B=_e(Ie[0]);t.texStorage2D(e.TEXTURE_2D,te,Te,B.width,B.height)}for(let B=0,q=Ie.length;B<q;B++)fe=Ie[B],be?x&&t.texSubImage2D(e.TEXTURE_2D,B,0,0,le,Ee,fe):t.texImage2D(e.TEXTURE_2D,B,Te,le,Ee,fe);o.generateMipmaps=!1}else if(be){if(We){const B=_e(Q);t.texStorage2D(e.TEXTURE_2D,te,Te,B.width,B.height)}x&&t.texSubImage2D(e.TEXTURE_2D,0,0,0,le,Ee,Q)}else t.texImage2D(e.TEXTURE_2D,0,Te,le,Ee,Q);l(o)&&r(Y),he.__version=k.version,o.onUpdate&&o.onUpdate(o)}u.__version=o.version}function J(u,o,I){if(o.image.length!==6)return;const Y=Ze(u,o),K=o.source;t.bindTexture(e.TEXTURE_CUBE_MAP,u.__webglTexture,e.TEXTURE0+I);const k=i.get(K);if(K.version!==k.__version||Y===!0){t.activeTexture(e.TEXTURE0+I);const he=tt.getPrimaries(tt.workingColorSpace),re=o.colorSpace===Bt?null:tt.getPrimaries(o.colorSpace),ce=o.colorSpace===Bt||he===re?e.NONE:e.BROWSER_DEFAULT_WEBGL;e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,o.flipY),e.pixelStorei(e.UNPACK_PREMULTIPLY_ALPHA_WEBGL,o.premultiplyAlpha),e.pixelStorei(e.UNPACK_ALIGNMENT,o.unpackAlignment),e.pixelStorei(e.UNPACK_COLORSPACE_CONVERSION_WEBGL,ce);const Ne=o.isCompressedTexture||o.image[0].isCompressedTexture,Q=o.image[0]&&o.image[0].isDataTexture,le=[];for(let q=0;q<6;q++)!Ne&&!Q?le[q]=b(o.image[q],!0,s.maxCubemapSize):le[q]=Q?o.image[q].image:o.image[q],le[q]=Ye(o,le[q]);const Ee=le[0],Te=a.convert(o.format,o.colorSpace),fe=a.convert(o.type),Ie=A(o.internalFormat,Te,fe,o.colorSpace),be=o.isVideoTexture!==!0,We=k.__version===void 0||Y===!0,x=K.dataReady;let te=w(o,Ee);Ge(e.TEXTURE_CUBE_MAP,o);let B;if(Ne){be&&We&&t.texStorage2D(e.TEXTURE_CUBE_MAP,te,Ie,Ee.width,Ee.height);for(let q=0;q<6;q++){B=le[q].mipmaps;for(let oe=0;oe<B.length;oe++){const ae=B[oe];o.format!==xt?Te!==null?be?x&&t.compressedTexSubImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+q,oe,0,0,ae.width,ae.height,Te,ae.data):t.compressedTexImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+q,oe,Ie,ae.width,ae.height,0,ae.data):console.warn("THREE.WebGLRenderer: Attempt to load unsupported compressed texture format in .setTextureCube()"):be?x&&t.texSubImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+q,oe,0,0,ae.width,ae.height,Te,fe,ae.data):t.texImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+q,oe,Ie,ae.width,ae.height,0,Te,fe,ae.data)}}}else{if(B=o.mipmaps,be&&We){B.length>0&&te++;const q=_e(le[0]);t.texStorage2D(e.TEXTURE_CUBE_MAP,te,Ie,q.width,q.height)}for(let q=0;q<6;q++)if(Q){be?x&&t.texSubImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+q,0,0,0,le[q].width,le[q].height,Te,fe,le[q].data):t.texImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+q,0,Ie,le[q].width,le[q].height,0,Te,fe,le[q].data);for(let oe=0;oe<B.length;oe++){const Ce=B[oe].image[q].image;be?x&&t.texSubImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+q,oe+1,0,0,Ce.width,Ce.height,Te,fe,Ce.data):t.texImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+q,oe+1,Ie,Ce.width,Ce.height,0,Te,fe,Ce.data)}}else{be?x&&t.texSubImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+q,0,0,0,Te,fe,le[q]):t.texImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+q,0,Ie,Te,fe,le[q]);for(let oe=0;oe<B.length;oe++){const ae=B[oe];be?x&&t.texSubImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+q,oe+1,0,0,Te,fe,ae.image[q]):t.texImage2D(e.TEXTURE_CUBE_MAP_POSITIVE_X+q,oe+1,Ie,Te,fe,ae.image[q])}}}l(o)&&r(e.TEXTURE_CUBE_MAP),k.__version=K.version,o.onUpdate&&o.onUpdate(o)}u.__version=o.version}function ue(u,o,I,Y,K,k){const he=a.convert(I.format,I.colorSpace),re=a.convert(I.type),ce=A(I.internalFormat,he,re,I.colorSpace),Ne=i.get(o),Q=i.get(I);if(Q.__renderTarget=o,!Ne.__hasExternalTextures){const le=Math.max(1,o.width>>k),Ee=Math.max(1,o.height>>k);K===e.TEXTURE_3D||K===e.TEXTURE_2D_ARRAY?t.texImage3D(K,k,ce,le,Ee,o.depth,0,he,re,null):t.texImage2D(K,k,ce,le,Ee,0,he,re,null)}t.bindFramebuffer(e.FRAMEBUFFER,u),we(o)?f.framebufferTexture2DMultisampleEXT(e.FRAMEBUFFER,Y,K,Q.__webglTexture,0,De(o)):(K===e.TEXTURE_2D||K>=e.TEXTURE_CUBE_MAP_POSITIVE_X&&K<=e.TEXTURE_CUBE_MAP_NEGATIVE_Z)&&e.framebufferTexture2D(e.FRAMEBUFFER,Y,K,Q.__webglTexture,k),t.bindFramebuffer(e.FRAMEBUFFER,null)}function ie(u,o,I){if(e.bindRenderbuffer(e.RENDERBUFFER,u),o.depthBuffer){const Y=o.depthTexture,K=Y&&Y.isDepthTexture?Y.type:null,k=g(o.stencilBuffer,K),he=o.stencilBuffer?e.DEPTH_STENCIL_ATTACHMENT:e.DEPTH_ATTACHMENT,re=De(o);we(o)?f.renderbufferStorageMultisampleEXT(e.RENDERBUFFER,re,k,o.width,o.height):I?e.renderbufferStorageMultisample(e.RENDERBUFFER,re,k,o.width,o.height):e.renderbufferStorage(e.RENDERBUFFER,k,o.width,o.height),e.framebufferRenderbuffer(e.FRAMEBUFFER,he,e.RENDERBUFFER,u)}else{const Y=o.textures;for(let K=0;K<Y.length;K++){const k=Y[K],he=a.convert(k.format,k.colorSpace),re=a.convert(k.type),ce=A(k.internalFormat,he,re,k.colorSpace),Ne=De(o);I&&we(o)===!1?e.renderbufferStorageMultisample(e.RENDERBUFFER,Ne,ce,o.width,o.height):we(o)?f.renderbufferStorageMultisampleEXT(e.RENDERBUFFER,Ne,ce,o.width,o.height):e.renderbufferStorage(e.RENDERBUFFER,ce,o.width,o.height)}}e.bindRenderbuffer(e.RENDERBUFFER,null)}function Me(u,o){if(o&&o.isWebGLCubeRenderTarget)throw new Error("Depth Texture with cube render targets is not supported");if(t.bindFramebuffer(e.FRAMEBUFFER,u),!(o.depthTexture&&o.depthTexture.isDepthTexture))throw new Error("renderTarget.depthTexture must be an instance of THREE.DepthTexture");const Y=i.get(o.depthTexture);Y.__renderTarget=o,(!Y.__webglTexture||o.depthTexture.image.width!==o.width||o.depthTexture.image.height!==o.height)&&(o.depthTexture.image.width=o.width,o.depthTexture.image.height=o.height,o.depthTexture.needsUpdate=!0),Z(o.depthTexture,0);const K=Y.__webglTexture,k=De(o);if(o.depthTexture.format===Qn)we(o)?f.framebufferTexture2DMultisampleEXT(e.FRAMEBUFFER,e.DEPTH_ATTACHMENT,e.TEXTURE_2D,K,0,k):e.framebufferTexture2D(e.FRAMEBUFFER,e.DEPTH_ATTACHMENT,e.TEXTURE_2D,K,0);else if(o.depthTexture.format===vn)we(o)?f.framebufferTexture2DMultisampleEXT(e.FRAMEBUFFER,e.DEPTH_STENCIL_ATTACHMENT,e.TEXTURE_2D,K,0,k):e.framebufferTexture2D(e.FRAMEBUFFER,e.DEPTH_STENCIL_ATTACHMENT,e.TEXTURE_2D,K,0);else throw new Error("Unknown depthTexture format")}function Re(u){const o=i.get(u),I=u.isWebGLCubeRenderTarget===!0;if(o.__boundDepthTexture!==u.depthTexture){const Y=u.depthTexture;if(o.__depthDisposeCallback&&o.__depthDisposeCallback(),Y){const K=()=>{delete o.__boundDepthTexture,delete o.__depthDisposeCallback,Y.removeEventListener("dispose",K)};Y.addEventListener("dispose",K),o.__depthDisposeCallback=K}o.__boundDepthTexture=Y}if(u.depthTexture&&!o.__autoAllocateDepthBuffer){if(I)throw new Error("target.depthTexture not supported in Cube render targets");Me(o.__webglFramebuffer,u)}else if(I){o.__webglDepthbuffer=[];for(let Y=0;Y<6;Y++)if(t.bindFramebuffer(e.FRAMEBUFFER,o.__webglFramebuffer[Y]),o.__webglDepthbuffer[Y]===void 0)o.__webglDepthbuffer[Y]=e.createRenderbuffer(),ie(o.__webglDepthbuffer[Y],u,!1);else{const K=u.stencilBuffer?e.DEPTH_STENCIL_ATTACHMENT:e.DEPTH_ATTACHMENT,k=o.__webglDepthbuffer[Y];e.bindRenderbuffer(e.RENDERBUFFER,k),e.framebufferRenderbuffer(e.FRAMEBUFFER,K,e.RENDERBUFFER,k)}}else if(t.bindFramebuffer(e.FRAMEBUFFER,o.__webglFramebuffer),o.__webglDepthbuffer===void 0)o.__webglDepthbuffer=e.createRenderbuffer(),ie(o.__webglDepthbuffer,u,!1);else{const Y=u.stencilBuffer?e.DEPTH_STENCIL_ATTACHMENT:e.DEPTH_ATTACHMENT,K=o.__webglDepthbuffer;e.bindRenderbuffer(e.RENDERBUFFER,K),e.framebufferRenderbuffer(e.FRAMEBUFFER,Y,e.RENDERBUFFER,K)}t.bindFramebuffer(e.FRAMEBUFFER,null)}function Ue(u,o,I){const Y=i.get(u);o!==void 0&&ue(Y.__webglFramebuffer,u,u.texture,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,0),I!==void 0&&Re(u)}function $e(u){const o=u.texture,I=i.get(u),Y=i.get(o);u.addEventListener("dispose",R);const K=u.textures,k=u.isWebGLCubeRenderTarget===!0,he=K.length>1;if(he||(Y.__webglTexture===void 0&&(Y.__webglTexture=e.createTexture()),Y.__version=o.version,h.memory.textures++),k){I.__webglFramebuffer=[];for(let re=0;re<6;re++)if(o.mipmaps&&o.mipmaps.length>0){I.__webglFramebuffer[re]=[];for(let ce=0;ce<o.mipmaps.length;ce++)I.__webglFramebuffer[re][ce]=e.createFramebuffer()}else I.__webglFramebuffer[re]=e.createFramebuffer()}else{if(o.mipmaps&&o.mipmaps.length>0){I.__webglFramebuffer=[];for(let re=0;re<o.mipmaps.length;re++)I.__webglFramebuffer[re]=e.createFramebuffer()}else I.__webglFramebuffer=e.createFramebuffer();if(he)for(let re=0,ce=K.length;re<ce;re++){const Ne=i.get(K[re]);Ne.__webglTexture===void 0&&(Ne.__webglTexture=e.createTexture(),h.memory.textures++)}if(u.samples>0&&we(u)===!1){I.__webglMultisampledFramebuffer=e.createFramebuffer(),I.__webglColorRenderbuffer=[],t.bindFramebuffer(e.FRAMEBUFFER,I.__webglMultisampledFramebuffer);for(let re=0;re<K.length;re++){const ce=K[re];I.__webglColorRenderbuffer[re]=e.createRenderbuffer(),e.bindRenderbuffer(e.RENDERBUFFER,I.__webglColorRenderbuffer[re]);const Ne=a.convert(ce.format,ce.colorSpace),Q=a.convert(ce.type),le=A(ce.internalFormat,Ne,Q,ce.colorSpace,u.isXRRenderTarget===!0),Ee=De(u);e.renderbufferStorageMultisample(e.RENDERBUFFER,Ee,le,u.width,u.height),e.framebufferRenderbuffer(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0+re,e.RENDERBUFFER,I.__webglColorRenderbuffer[re])}e.bindRenderbuffer(e.RENDERBUFFER,null),u.depthBuffer&&(I.__webglDepthRenderbuffer=e.createRenderbuffer(),ie(I.__webglDepthRenderbuffer,u,!0)),t.bindFramebuffer(e.FRAMEBUFFER,null)}}if(k){t.bindTexture(e.TEXTURE_CUBE_MAP,Y.__webglTexture),Ge(e.TEXTURE_CUBE_MAP,o);for(let re=0;re<6;re++)if(o.mipmaps&&o.mipmaps.length>0)for(let ce=0;ce<o.mipmaps.length;ce++)ue(I.__webglFramebuffer[re][ce],u,o,e.COLOR_ATTACHMENT0,e.TEXTURE_CUBE_MAP_POSITIVE_X+re,ce);else ue(I.__webglFramebuffer[re],u,o,e.COLOR_ATTACHMENT0,e.TEXTURE_CUBE_MAP_POSITIVE_X+re,0);l(o)&&r(e.TEXTURE_CUBE_MAP),t.unbindTexture()}else if(he){for(let re=0,ce=K.length;re<ce;re++){const Ne=K[re],Q=i.get(Ne);t.bindTexture(e.TEXTURE_2D,Q.__webglTexture),Ge(e.TEXTURE_2D,Ne),ue(I.__webglFramebuffer,u,Ne,e.COLOR_ATTACHMENT0+re,e.TEXTURE_2D,0),l(Ne)&&r(e.TEXTURE_2D)}t.unbindTexture()}else{let re=e.TEXTURE_2D;if((u.isWebGL3DRenderTarget||u.isWebGLArrayRenderTarget)&&(re=u.isWebGL3DRenderTarget?e.TEXTURE_3D:e.TEXTURE_2D_ARRAY),t.bindTexture(re,Y.__webglTexture),Ge(re,o),o.mipmaps&&o.mipmaps.length>0)for(let ce=0;ce<o.mipmaps.length;ce++)ue(I.__webglFramebuffer[ce],u,o,e.COLOR_ATTACHMENT0,re,ce);else ue(I.__webglFramebuffer,u,o,e.COLOR_ATTACHMENT0,re,0);l(o)&&r(re),t.unbindTexture()}u.depthBuffer&&Re(u)}function ye(u){const o=u.textures;for(let I=0,Y=o.length;I<Y;I++){const K=o[I];if(l(K)){const k=y(u),he=i.get(K).__webglTexture;t.bindTexture(k,he),r(k),t.unbindTexture()}}}const je=[],E=[];function ut(u){if(u.samples>0){if(we(u)===!1){const o=u.textures,I=u.width,Y=u.height;let K=e.COLOR_BUFFER_BIT;const k=u.stencilBuffer?e.DEPTH_STENCIL_ATTACHMENT:e.DEPTH_ATTACHMENT,he=i.get(u),re=o.length>1;if(re)for(let ce=0;ce<o.length;ce++)t.bindFramebuffer(e.FRAMEBUFFER,he.__webglMultisampledFramebuffer),e.framebufferRenderbuffer(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0+ce,e.RENDERBUFFER,null),t.bindFramebuffer(e.FRAMEBUFFER,he.__webglFramebuffer),e.framebufferTexture2D(e.DRAW_FRAMEBUFFER,e.COLOR_ATTACHMENT0+ce,e.TEXTURE_2D,null,0);t.bindFramebuffer(e.READ_FRAMEBUFFER,he.__webglMultisampledFramebuffer),t.bindFramebuffer(e.DRAW_FRAMEBUFFER,he.__webglFramebuffer);for(let ce=0;ce<o.length;ce++){if(u.resolveDepthBuffer&&(u.depthBuffer&&(K|=e.DEPTH_BUFFER_BIT),u.stencilBuffer&&u.resolveStencilBuffer&&(K|=e.STENCIL_BUFFER_BIT)),re){e.framebufferRenderbuffer(e.READ_FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.RENDERBUFFER,he.__webglColorRenderbuffer[ce]);const Ne=i.get(o[ce]).__webglTexture;e.framebufferTexture2D(e.DRAW_FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,Ne,0)}e.blitFramebuffer(0,0,I,Y,0,0,I,Y,K,e.NEAREST),P===!0&&(je.length=0,E.length=0,je.push(e.COLOR_ATTACHMENT0+ce),u.depthBuffer&&u.resolveDepthBuffer===!1&&(je.push(k),E.push(k),e.invalidateFramebuffer(e.DRAW_FRAMEBUFFER,E)),e.invalidateFramebuffer(e.READ_FRAMEBUFFER,je))}if(t.bindFramebuffer(e.READ_FRAMEBUFFER,null),t.bindFramebuffer(e.DRAW_FRAMEBUFFER,null),re)for(let ce=0;ce<o.length;ce++){t.bindFramebuffer(e.FRAMEBUFFER,he.__webglMultisampledFramebuffer),e.framebufferRenderbuffer(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0+ce,e.RENDERBUFFER,he.__webglColorRenderbuffer[ce]);const Ne=i.get(o[ce]).__webglTexture;t.bindFramebuffer(e.FRAMEBUFFER,he.__webglFramebuffer),e.framebufferTexture2D(e.DRAW_FRAMEBUFFER,e.COLOR_ATTACHMENT0+ce,e.TEXTURE_2D,Ne,0)}t.bindFramebuffer(e.DRAW_FRAMEBUFFER,he.__webglMultisampledFramebuffer)}else if(u.depthBuffer&&u.resolveDepthBuffer===!1&&P){const o=u.stencilBuffer?e.DEPTH_STENCIL_ATTACHMENT:e.DEPTH_ATTACHMENT;e.invalidateFramebuffer(e.DRAW_FRAMEBUFFER,[o])}}}function De(u){return Math.min(s.maxSamples,u.samples)}function we(u){const o=i.get(u);return u.samples>0&&n.has("WEBGL_multisampled_render_to_texture")===!0&&o.__useRenderToTexture!==!1}function me(u){const o=h.render.frame;D.get(u)!==o&&(D.set(u,o),u.update())}function Ye(u,o){const I=u.colorSpace,Y=u.format,K=u.type;return u.isCompressedTexture===!0||u.isVideoTexture===!0||I!==on&&I!==Bt&&(tt.getTransfer(I)===qe?(Y!==xt||K!==It)&&console.warn("THREE.WebGLTextures: sRGB encoded textures have to use RGBAFormat and UnsignedByteType."):console.error("THREE.WebGLTextures: Unsupported texture color space:",I)),o}function _e(u){return typeof HTMLImageElement<"u"&&u instanceof HTMLImageElement?(v.width=u.naturalWidth||u.width,v.height=u.naturalHeight||u.height):typeof VideoFrame<"u"&&u instanceof VideoFrame?(v.width=u.displayWidth,v.height=u.displayHeight):(v.width=u.width,v.height=u.height),v}this.allocateTextureUnit=G,this.resetTextureUnits=H,this.setTexture2D=Z,this.setTexture2DArray=W,this.setTexture3D=j,this.setTextureCube=V,this.rebindTextures=Ue,this.setupRenderTarget=$e,this.updateRenderTargetMipmap=ye,this.updateMultisampleRenderTarget=ut,this.setupDepthRenderbuffer=Re,this.setupFrameBufferTexture=ue,this.useMultisampledRTT=we}function Zf(e,n){function t(i,s=Bt){let a;const h=tt.getTransfer(s);if(i===It)return e.UNSIGNED_BYTE;if(i===Sr)return e.UNSIGNED_SHORT_4_4_4_4;if(i===Mr)return e.UNSIGNED_SHORT_5_5_5_1;if(i===Da)return e.UNSIGNED_INT_5_9_9_9_REV;if(i===wa)return e.BYTE;if(i===Ia)return e.SHORT;if(i===Sn)return e.UNSIGNED_SHORT;if(i===Ar)return e.INT;if(i===rn)return e.UNSIGNED_INT;if(i===Dt)return e.FLOAT;if(i===Tn)return e.HALF_FLOAT;if(i===ya)return e.ALPHA;if(i===Na)return e.RGB;if(i===xt)return e.RGBA;if(i===Oa)return e.LUMINANCE;if(i===Fa)return e.LUMINANCE_ALPHA;if(i===Qn)return e.DEPTH_COMPONENT;if(i===vn)return e.DEPTH_STENCIL;if(i===Ba)return e.RED;if(i===Rr)return e.RED_INTEGER;if(i===Ga)return e.RG;if(i===Cr)return e.RG_INTEGER;if(i===br)return e.RGBA_INTEGER;if(i===Pn||i===Ln||i===Un||i===Dn)if(h===qe)if(a=n.get("WEBGL_compressed_texture_s3tc_srgb"),a!==null){if(i===Pn)return a.COMPRESSED_SRGB_S3TC_DXT1_EXT;if(i===Ln)return a.COMPRESSED_SRGB_ALPHA_S3TC_DXT1_EXT;if(i===Un)return a.COMPRESSED_SRGB_ALPHA_S3TC_DXT3_EXT;if(i===Dn)return a.COMPRESSED_SRGB_ALPHA_S3TC_DXT5_EXT}else return null;else if(a=n.get("WEBGL_compressed_texture_s3tc"),a!==null){if(i===Pn)return a.COMPRESSED_RGB_S3TC_DXT1_EXT;if(i===Ln)return a.COMPRESSED_RGBA_S3TC_DXT1_EXT;if(i===Un)return a.COMPRESSED_RGBA_S3TC_DXT3_EXT;if(i===Dn)return a.COMPRESSED_RGBA_S3TC_DXT5_EXT}else return null;if(i===oi||i===si||i===ci||i===li)if(a=n.get("WEBGL_compressed_texture_pvrtc"),a!==null){if(i===oi)return a.COMPRESSED_RGB_PVRTC_4BPPV1_IMG;if(i===si)return a.COMPRESSED_RGB_PVRTC_2BPPV1_IMG;if(i===ci)return a.COMPRESSED_RGBA_PVRTC_4BPPV1_IMG;if(i===li)return a.COMPRESSED_RGBA_PVRTC_2BPPV1_IMG}else return null;if(i===fi||i===di||i===ui)if(a=n.get("WEBGL_compressed_texture_etc"),a!==null){if(i===fi||i===di)return h===qe?a.COMPRESSED_SRGB8_ETC2:a.COMPRESSED_RGB8_ETC2;if(i===ui)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ETC2_EAC:a.COMPRESSED_RGBA8_ETC2_EAC}else return null;if(i===pi||i===hi||i===mi||i===_i||i===gi||i===vi||i===Ei||i===Si||i===Mi||i===Ti||i===xi||i===Ai||i===Ri||i===Ci)if(a=n.get("WEBGL_compressed_texture_astc"),a!==null){if(i===pi)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_4x4_KHR:a.COMPRESSED_RGBA_ASTC_4x4_KHR;if(i===hi)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_5x4_KHR:a.COMPRESSED_RGBA_ASTC_5x4_KHR;if(i===mi)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_5x5_KHR:a.COMPRESSED_RGBA_ASTC_5x5_KHR;if(i===_i)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_6x5_KHR:a.COMPRESSED_RGBA_ASTC_6x5_KHR;if(i===gi)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_6x6_KHR:a.COMPRESSED_RGBA_ASTC_6x6_KHR;if(i===vi)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_8x5_KHR:a.COMPRESSED_RGBA_ASTC_8x5_KHR;if(i===Ei)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_8x6_KHR:a.COMPRESSED_RGBA_ASTC_8x6_KHR;if(i===Si)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_8x8_KHR:a.COMPRESSED_RGBA_ASTC_8x8_KHR;if(i===Mi)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_10x5_KHR:a.COMPRESSED_RGBA_ASTC_10x5_KHR;if(i===Ti)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_10x6_KHR:a.COMPRESSED_RGBA_ASTC_10x6_KHR;if(i===xi)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_10x8_KHR:a.COMPRESSED_RGBA_ASTC_10x8_KHR;if(i===Ai)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_10x10_KHR:a.COMPRESSED_RGBA_ASTC_10x10_KHR;if(i===Ri)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_12x10_KHR:a.COMPRESSED_RGBA_ASTC_12x10_KHR;if(i===Ci)return h===qe?a.COMPRESSED_SRGB8_ALPHA8_ASTC_12x12_KHR:a.COMPRESSED_RGBA_ASTC_12x12_KHR}else return null;if(i===wn||i===bi||i===Pi)if(a=n.get("EXT_texture_compression_bptc"),a!==null){if(i===wn)return h===qe?a.COMPRESSED_SRGB_ALPHA_BPTC_UNORM_EXT:a.COMPRESSED_RGBA_BPTC_UNORM_EXT;if(i===bi)return a.COMPRESSED_RGB_BPTC_SIGNED_FLOAT_EXT;if(i===Pi)return a.COMPRESSED_RGB_BPTC_UNSIGNED_FLOAT_EXT}else return null;if(i===Ha||i===Li||i===Ui||i===Di)if(a=n.get("EXT_texture_compression_rgtc"),a!==null){if(i===wn)return a.COMPRESSED_RED_RGTC1_EXT;if(i===Li)return a.COMPRESSED_SIGNED_RED_RGTC1_EXT;if(i===Ui)return a.COMPRESSED_RED_GREEN_RGTC2_EXT;if(i===Di)return a.COMPRESSED_SIGNED_RED_GREEN_RGTC2_EXT}else return null;return i===nn?e.UNSIGNED_INT_24_8:e[i]!==void 0?e[i]:null}return{convert:t}}const Qf={type:"move"};class Gn{constructor(){this._targetRay=null,this._grip=null,this._hand=null}getHandSpace(){return this._hand===null&&(this._hand=new fn,this._hand.matrixAutoUpdate=!1,this._hand.visible=!1,this._hand.joints={},this._hand.inputState={pinching:!1}),this._hand}getTargetRaySpace(){return this._targetRay===null&&(this._targetRay=new fn,this._targetRay.matrixAutoUpdate=!1,this._targetRay.visible=!1,this._targetRay.hasLinearVelocity=!1,this._targetRay.linearVelocity=new ke,this._targetRay.hasAngularVelocity=!1,this._targetRay.angularVelocity=new ke),this._targetRay}getGripSpace(){return this._grip===null&&(this._grip=new fn,this._grip.matrixAutoUpdate=!1,this._grip.visible=!1,this._grip.hasLinearVelocity=!1,this._grip.linearVelocity=new ke,this._grip.hasAngularVelocity=!1,this._grip.angularVelocity=new ke),this._grip}dispatchEvent(n){return this._targetRay!==null&&this._targetRay.dispatchEvent(n),this._grip!==null&&this._grip.dispatchEvent(n),this._hand!==null&&this._hand.dispatchEvent(n),this}connect(n){if(n&&n.hand){const t=this._hand;if(t)for(const i of n.hand.values())this._getHandJoint(t,i)}return this.dispatchEvent({type:"connected",data:n}),this}disconnect(n){return this.dispatchEvent({type:"disconnected",data:n}),this._targetRay!==null&&(this._targetRay.visible=!1),this._grip!==null&&(this._grip.visible=!1),this._hand!==null&&(this._hand.visible=!1),this}update(n,t,i){let s=null,a=null,h=null;const f=this._targetRay,P=this._grip,v=this._hand;if(n&&t.session.visibilityState!=="visible-blurred"){if(v&&n.hand){h=!0;for(const b of n.hand.values()){const l=t.getJointPose(b,i),r=this._getHandJoint(v,b);l!==null&&(r.matrix.fromArray(l.transform.matrix),r.matrix.decompose(r.position,r.rotation,r.scale),r.matrixWorldNeedsUpdate=!0,r.jointRadius=l.radius),r.visible=l!==null}const D=v.joints["index-finger-tip"],T=v.joints["thumb-tip"],m=D.position.distanceTo(T.position),_=.02,U=.005;v.inputState.pinching&&m>_+U?(v.inputState.pinching=!1,this.dispatchEvent({type:"pinchend",handedness:n.handedness,target:this})):!v.inputState.pinching&&m<=_-U&&(v.inputState.pinching=!0,this.dispatchEvent({type:"pinchstart",handedness:n.handedness,target:this}))}else P!==null&&n.gripSpace&&(a=t.getPose(n.gripSpace,i),a!==null&&(P.matrix.fromArray(a.transform.matrix),P.matrix.decompose(P.position,P.rotation,P.scale),P.matrixWorldNeedsUpdate=!0,a.linearVelocity?(P.hasLinearVelocity=!0,P.linearVelocity.copy(a.linearVelocity)):P.hasLinearVelocity=!1,a.angularVelocity?(P.hasAngularVelocity=!0,P.angularVelocity.copy(a.angularVelocity)):P.hasAngularVelocity=!1));f!==null&&(s=t.getPose(n.targetRaySpace,i),s===null&&a!==null&&(s=a),s!==null&&(f.matrix.fromArray(s.transform.matrix),f.matrix.decompose(f.position,f.rotation,f.scale),f.matrixWorldNeedsUpdate=!0,s.linearVelocity?(f.hasLinearVelocity=!0,f.linearVelocity.copy(s.linearVelocity)):f.hasLinearVelocity=!1,s.angularVelocity?(f.hasAngularVelocity=!0,f.angularVelocity.copy(s.angularVelocity)):f.hasAngularVelocity=!1,this.dispatchEvent(Qf)))}return f!==null&&(f.visible=s!==null),P!==null&&(P.visible=a!==null),v!==null&&(v.visible=h!==null),this}_getHandJoint(n,t){if(n.joints[t.jointName]===void 0){const i=new fn;i.matrixAutoUpdate=!1,i.visible=!1,n.joints[t.jointName]=i,n.add(i)}return n.joints[t.jointName]}}const Jf=`
void main() {

	gl_Position = vec4( position, 1.0 );

}`,jf=`
uniform sampler2DArray depthColor;
uniform float depthWidth;
uniform float depthHeight;

void main() {

	vec2 coord = vec2( gl_FragCoord.x / depthWidth, gl_FragCoord.y / depthHeight );

	if ( coord.x >= 1.0 ) {

		gl_FragDepth = texture( depthColor, vec3( coord.x - 1.0, coord.y, 1 ) ).r;

	} else {

		gl_FragDepth = texture( depthColor, vec3( coord.x, coord.y, 0 ) ).r;

	}

}`;class ed{constructor(){this.texture=null,this.mesh=null,this.depthNear=0,this.depthFar=0}init(n,t,i){if(this.texture===null){const s=new Tr,a=n.properties.get(s);a.__webglTexture=t.texture,(t.depthNear!=i.depthNear||t.depthFar!=i.depthFar)&&(this.depthNear=t.depthNear,this.depthFar=t.depthFar),this.texture=s}}getMesh(n){if(this.texture!==null&&this.mesh===null){const t=n.cameras[0].viewport,i=new yt({vertexShader:Jf,fragmentShader:jf,uniforms:{depthColor:{value:this.texture},depthWidth:{value:t.z},depthHeight:{value:t.w}}});this.mesh=new _t(new xr(20,20),i)}return this.mesh}reset(){this.texture=null,this.mesh=null}getDepthTexture(){return this.texture}}class td extends Zr{constructor(n,t){super();const i=this;let s=null,a=1,h=null,f="local-floor",P=1,v=null,D=null,T=null,m=null,_=null,U=null;const b=new ed,l=t.getContextAttributes();let r=null,y=null;const A=[],g=[],w=new nt;let S=null;const R=new en;R.viewport=new ft;const N=new en;N.viewport=new ft;const p=[R,N],d=new Qr;let M=null,H=null;this.cameraAutoUpdate=!0,this.enabled=!1,this.isPresenting=!1,this.getController=function(X){let J=A[X];return J===void 0&&(J=new Gn,A[X]=J),J.getTargetRaySpace()},this.getControllerGrip=function(X){let J=A[X];return J===void 0&&(J=new Gn,A[X]=J),J.getGripSpace()},this.getHand=function(X){let J=A[X];return J===void 0&&(J=new Gn,A[X]=J),J.getHandSpace()};function G(X){const J=g.indexOf(X.inputSource);if(J===-1)return;const ue=A[J];ue!==void 0&&(ue.update(X.inputSource,X.frame,v||h),ue.dispatchEvent({type:X.type,data:X.inputSource}))}function z(){s.removeEventListener("select",G),s.removeEventListener("selectstart",G),s.removeEventListener("selectend",G),s.removeEventListener("squeeze",G),s.removeEventListener("squeezestart",G),s.removeEventListener("squeezeend",G),s.removeEventListener("end",z),s.removeEventListener("inputsourceschange",Z);for(let X=0;X<A.length;X++){const J=g[X];J!==null&&(g[X]=null,A[X].disconnect(J))}M=null,H=null,b.reset(),n.setRenderTarget(r),_=null,m=null,T=null,s=null,y=null,Ze.stop(),i.isPresenting=!1,n.setPixelRatio(S),n.setSize(w.width,w.height,!1),i.dispatchEvent({type:"sessionend"})}this.setFramebufferScaleFactor=function(X){a=X,i.isPresenting===!0&&console.warn("THREE.WebXRManager: Cannot change framebuffer scale while presenting.")},this.setReferenceSpaceType=function(X){f=X,i.isPresenting===!0&&console.warn("THREE.WebXRManager: Cannot change reference space type while presenting.")},this.getReferenceSpace=function(){return v||h},this.setReferenceSpace=function(X){v=X},this.getBaseLayer=function(){return m!==null?m:_},this.getBinding=function(){return T},this.getFrame=function(){return U},this.getSession=function(){return s},this.setSession=async function(X){if(s=X,s!==null){if(r=n.getRenderTarget(),s.addEventListener("select",G),s.addEventListener("selectstart",G),s.addEventListener("selectend",G),s.addEventListener("squeeze",G),s.addEventListener("squeezestart",G),s.addEventListener("squeezeend",G),s.addEventListener("end",z),s.addEventListener("inputsourceschange",Z),l.xrCompatible!==!0&&await t.makeXRCompatible(),S=n.getPixelRatio(),n.getSize(w),s.renderState.layers===void 0){const J={antialias:l.antialias,alpha:!0,depth:l.depth,stencil:l.stencil,framebufferScaleFactor:a};_=new XRWebGLLayer(s,t,J),s.updateRenderState({baseLayer:_}),n.setPixelRatio(1),n.setSize(_.framebufferWidth,_.framebufferHeight,!1),y=new zt(_.framebufferWidth,_.framebufferHeight,{format:xt,type:It,colorSpace:n.outputColorSpace,stencilBuffer:l.stencil})}else{let J=null,ue=null,ie=null;l.depth&&(ie=l.stencil?t.DEPTH24_STENCIL8:t.DEPTH_COMPONENT24,J=l.stencil?vn:Qn,ue=l.stencil?nn:rn);const Me={colorFormat:t.RGBA8,depthFormat:ie,scaleFactor:a};T=new XRWebGLBinding(s,t),m=T.createProjectionLayer(Me),s.updateRenderState({layers:[m]}),n.setPixelRatio(1),n.setSize(m.textureWidth,m.textureHeight,!1),y=new zt(m.textureWidth,m.textureHeight,{format:xt,type:It,depthTexture:new _r(m.textureWidth,m.textureHeight,ue,void 0,void 0,void 0,void 0,void 0,void 0,J),stencilBuffer:l.stencil,colorSpace:n.outputColorSpace,samples:l.antialias?4:0,resolveDepthBuffer:m.ignoreDepthValues===!1})}y.isXRRenderTarget=!0,this.setFoveation(P),v=null,h=await s.requestReferenceSpace(f),Ze.setContext(s),Ze.start(),i.isPresenting=!0,i.dispatchEvent({type:"sessionstart"})}},this.getEnvironmentBlendMode=function(){if(s!==null)return s.environmentBlendMode},this.getDepthTexture=function(){return b.getDepthTexture()};function Z(X){for(let J=0;J<X.removed.length;J++){const ue=X.removed[J],ie=g.indexOf(ue);ie>=0&&(g[ie]=null,A[ie].disconnect(ue))}for(let J=0;J<X.added.length;J++){const ue=X.added[J];let ie=g.indexOf(ue);if(ie===-1){for(let Re=0;Re<A.length;Re++)if(Re>=g.length){g.push(ue),ie=Re;break}else if(g[Re]===null){g[Re]=ue,ie=Re;break}if(ie===-1)break}const Me=A[ie];Me&&Me.connect(ue)}}const W=new ke,j=new ke;function V(X,J,ue){W.setFromMatrixPosition(J.matrixWorld),j.setFromMatrixPosition(ue.matrixWorld);const ie=W.distanceTo(j),Me=J.projectionMatrix.elements,Re=ue.projectionMatrix.elements,Ue=Me[14]/(Me[10]-1),$e=Me[14]/(Me[10]+1),ye=(Me[9]+1)/Me[5],je=(Me[9]-1)/Me[5],E=(Me[8]-1)/Me[0],ut=(Re[8]+1)/Re[0],De=Ue*E,we=Ue*ut,me=ie/(-E+ut),Ye=me*-E;if(J.matrixWorld.decompose(X.position,X.quaternion,X.scale),X.translateX(Ye),X.translateZ(me),X.matrixWorld.compose(X.position,X.quaternion,X.scale),X.matrixWorldInverse.copy(X.matrixWorld).invert(),Me[10]===-1)X.projectionMatrix.copy(J.projectionMatrix),X.projectionMatrixInverse.copy(J.projectionMatrixInverse);else{const _e=Ue+me,u=$e+me,o=De-Ye,I=we+(ie-Ye),Y=ye*$e/u*_e,K=je*$e/u*_e;X.projectionMatrix.makePerspective(o,I,Y,K,_e,u),X.projectionMatrixInverse.copy(X.projectionMatrix).invert()}}function pe(X,J){J===null?X.matrixWorld.copy(X.matrix):X.matrixWorld.multiplyMatrices(J.matrixWorld,X.matrix),X.matrixWorldInverse.copy(X.matrixWorld).invert()}this.updateCamera=function(X){if(s===null)return;let J=X.near,ue=X.far;b.texture!==null&&(b.depthNear>0&&(J=b.depthNear),b.depthFar>0&&(ue=b.depthFar)),d.near=N.near=R.near=J,d.far=N.far=R.far=ue,(M!==d.near||H!==d.far)&&(s.updateRenderState({depthNear:d.near,depthFar:d.far}),M=d.near,H=d.far),R.layers.mask=X.layers.mask|2,N.layers.mask=X.layers.mask|4,d.layers.mask=R.layers.mask|N.layers.mask;const ie=X.parent,Me=d.cameras;pe(d,ie);for(let Re=0;Re<Me.length;Re++)pe(Me[Re],ie);Me.length===2?V(d,R,N):d.projectionMatrix.copy(R.projectionMatrix),Se(X,d,ie)};function Se(X,J,ue){ue===null?X.matrix.copy(J.matrixWorld):(X.matrix.copy(ue.matrixWorld),X.matrix.invert(),X.matrix.multiply(J.matrixWorld)),X.matrix.decompose(X.position,X.quaternion,X.scale),X.updateMatrixWorld(!0),X.projectionMatrix.copy(J.projectionMatrix),X.projectionMatrixInverse.copy(J.projectionMatrixInverse),X.isPerspectiveCamera&&(X.fov=Jr*2*Math.atan(1/X.projectionMatrix.elements[5]),X.zoom=1)}this.getCamera=function(){return d},this.getFoveation=function(){if(!(m===null&&_===null))return P},this.setFoveation=function(X){P=X,m!==null&&(m.fixedFoveation=X),_!==null&&_.fixedFoveation!==void 0&&(_.fixedFoveation=X)},this.hasDepthSensing=function(){return b.texture!==null},this.getDepthSensingMesh=function(){return b.getMesh(d)};let Le=null;function Ge(X,J){if(D=J.getViewerPose(v||h),U=J,D!==null){const ue=D.views;_!==null&&(n.setRenderTargetFramebuffer(y,_.framebuffer),n.setRenderTarget(y));let ie=!1;ue.length!==d.cameras.length&&(d.cameras.length=0,ie=!0);for(let Re=0;Re<ue.length;Re++){const Ue=ue[Re];let $e=null;if(_!==null)$e=_.getViewport(Ue);else{const je=T.getViewSubImage(m,Ue);$e=je.viewport,Re===0&&(n.setRenderTargetTextures(y,je.colorTexture,m.ignoreDepthValues?void 0:je.depthStencilTexture),n.setRenderTarget(y))}let ye=p[Re];ye===void 0&&(ye=new en,ye.layers.enable(Re),ye.viewport=new ft,p[Re]=ye),ye.matrix.fromArray(Ue.transform.matrix),ye.matrix.decompose(ye.position,ye.quaternion,ye.scale),ye.projectionMatrix.fromArray(Ue.projectionMatrix),ye.projectionMatrixInverse.copy(ye.projectionMatrix).invert(),ye.viewport.set($e.x,$e.y,$e.width,$e.height),Re===0&&(d.matrix.copy(ye.matrix),d.matrix.decompose(d.position,d.quaternion,d.scale)),ie===!0&&d.cameras.push(ye)}const Me=s.enabledFeatures;if(Me&&Me.includes("depth-sensing")){const Re=T.getDepthInformation(ue[0]);Re&&Re.isValid&&Re.texture&&b.init(n,Re,s.renderState)}}for(let ue=0;ue<A.length;ue++){const ie=g[ue],Me=A[ue];ie!==null&&Me!==void 0&&Me.update(ie,J,v||h)}Le&&Le(X,J),J.detectedPlanes&&i.dispatchEvent({type:"planesdetected",data:J}),U=null}const Ze=new Ir;Ze.setAnimationLoop(Ge),this.setAnimationLoop=function(X){Le=X},this.dispose=function(){}}}const Pt=new Ur,nd=new kt;function id(e,n){function t(l,r){l.matrixAutoUpdate===!0&&l.updateMatrix(),r.value.copy(l.matrix)}function i(l,r){r.color.getRGB(l.fogColor.value,Lr(e)),r.isFog?(l.fogNear.value=r.near,l.fogFar.value=r.far):r.isFogExp2&&(l.fogDensity.value=r.density)}function s(l,r,y,A,g){r.isMeshBasicMaterial||r.isMeshLambertMaterial?a(l,r):r.isMeshToonMaterial?(a(l,r),T(l,r)):r.isMeshPhongMaterial?(a(l,r),D(l,r)):r.isMeshStandardMaterial?(a(l,r),m(l,r),r.isMeshPhysicalMaterial&&_(l,r,g)):r.isMeshMatcapMaterial?(a(l,r),U(l,r)):r.isMeshDepthMaterial?a(l,r):r.isMeshDistanceMaterial?(a(l,r),b(l,r)):r.isMeshNormalMaterial?a(l,r):r.isLineBasicMaterial?(h(l,r),r.isLineDashedMaterial&&f(l,r)):r.isPointsMaterial?P(l,r,y,A):r.isSpriteMaterial?v(l,r):r.isShadowMaterial?(l.color.value.copy(r.color),l.opacity.value=r.opacity):r.isShaderMaterial&&(r.uniformsNeedUpdate=!1)}function a(l,r){l.opacity.value=r.opacity,r.color&&l.diffuse.value.copy(r.color),r.emissive&&l.emissive.value.copy(r.emissive).multiplyScalar(r.emissiveIntensity),r.map&&(l.map.value=r.map,t(r.map,l.mapTransform)),r.alphaMap&&(l.alphaMap.value=r.alphaMap,t(r.alphaMap,l.alphaMapTransform)),r.bumpMap&&(l.bumpMap.value=r.bumpMap,t(r.bumpMap,l.bumpMapTransform),l.bumpScale.value=r.bumpScale,r.side===gt&&(l.bumpScale.value*=-1)),r.normalMap&&(l.normalMap.value=r.normalMap,t(r.normalMap,l.normalMapTransform),l.normalScale.value.copy(r.normalScale),r.side===gt&&l.normalScale.value.negate()),r.displacementMap&&(l.displacementMap.value=r.displacementMap,t(r.displacementMap,l.displacementMapTransform),l.displacementScale.value=r.displacementScale,l.displacementBias.value=r.displacementBias),r.emissiveMap&&(l.emissiveMap.value=r.emissiveMap,t(r.emissiveMap,l.emissiveMapTransform)),r.specularMap&&(l.specularMap.value=r.specularMap,t(r.specularMap,l.specularMapTransform)),r.alphaTest>0&&(l.alphaTest.value=r.alphaTest);const y=n.get(r),A=y.envMap,g=y.envMapRotation;A&&(l.envMap.value=A,Pt.copy(g),Pt.x*=-1,Pt.y*=-1,Pt.z*=-1,A.isCubeTexture&&A.isRenderTargetTexture===!1&&(Pt.y*=-1,Pt.z*=-1),l.envMapRotation.value.setFromMatrix4(nd.makeRotationFromEuler(Pt)),l.flipEnvMap.value=A.isCubeTexture&&A.isRenderTargetTexture===!1?-1:1,l.reflectivity.value=r.reflectivity,l.ior.value=r.ior,l.refractionRatio.value=r.refractionRatio),r.lightMap&&(l.lightMap.value=r.lightMap,l.lightMapIntensity.value=r.lightMapIntensity,t(r.lightMap,l.lightMapTransform)),r.aoMap&&(l.aoMap.value=r.aoMap,l.aoMapIntensity.value=r.aoMapIntensity,t(r.aoMap,l.aoMapTransform))}function h(l,r){l.diffuse.value.copy(r.color),l.opacity.value=r.opacity,r.map&&(l.map.value=r.map,t(r.map,l.mapTransform))}function f(l,r){l.dashSize.value=r.dashSize,l.totalSize.value=r.dashSize+r.gapSize,l.scale.value=r.scale}function P(l,r,y,A){l.diffuse.value.copy(r.color),l.opacity.value=r.opacity,l.size.value=r.size*y,l.scale.value=A*.5,r.map&&(l.map.value=r.map,t(r.map,l.uvTransform)),r.alphaMap&&(l.alphaMap.value=r.alphaMap,t(r.alphaMap,l.alphaMapTransform)),r.alphaTest>0&&(l.alphaTest.value=r.alphaTest)}function v(l,r){l.diffuse.value.copy(r.color),l.opacity.value=r.opacity,l.rotation.value=r.rotation,r.map&&(l.map.value=r.map,t(r.map,l.mapTransform)),r.alphaMap&&(l.alphaMap.value=r.alphaMap,t(r.alphaMap,l.alphaMapTransform)),r.alphaTest>0&&(l.alphaTest.value=r.alphaTest)}function D(l,r){l.specular.value.copy(r.specular),l.shininess.value=Math.max(r.shininess,1e-4)}function T(l,r){r.gradientMap&&(l.gradientMap.value=r.gradientMap)}function m(l,r){l.metalness.value=r.metalness,r.metalnessMap&&(l.metalnessMap.value=r.metalnessMap,t(r.metalnessMap,l.metalnessMapTransform)),l.roughness.value=r.roughness,r.roughnessMap&&(l.roughnessMap.value=r.roughnessMap,t(r.roughnessMap,l.roughnessMapTransform)),r.envMap&&(l.envMapIntensity.value=r.envMapIntensity)}function _(l,r,y){l.ior.value=r.ior,r.sheen>0&&(l.sheenColor.value.copy(r.sheenColor).multiplyScalar(r.sheen),l.sheenRoughness.value=r.sheenRoughness,r.sheenColorMap&&(l.sheenColorMap.value=r.sheenColorMap,t(r.sheenColorMap,l.sheenColorMapTransform)),r.sheenRoughnessMap&&(l.sheenRoughnessMap.value=r.sheenRoughnessMap,t(r.sheenRoughnessMap,l.sheenRoughnessMapTransform))),r.clearcoat>0&&(l.clearcoat.value=r.clearcoat,l.clearcoatRoughness.value=r.clearcoatRoughness,r.clearcoatMap&&(l.clearcoatMap.value=r.clearcoatMap,t(r.clearcoatMap,l.clearcoatMapTransform)),r.clearcoatRoughnessMap&&(l.clearcoatRoughnessMap.value=r.clearcoatRoughnessMap,t(r.clearcoatRoughnessMap,l.clearcoatRoughnessMapTransform)),r.clearcoatNormalMap&&(l.clearcoatNormalMap.value=r.clearcoatNormalMap,t(r.clearcoatNormalMap,l.clearcoatNormalMapTransform),l.clearcoatNormalScale.value.copy(r.clearcoatNormalScale),r.side===gt&&l.clearcoatNormalScale.value.negate())),r.dispersion>0&&(l.dispersion.value=r.dispersion),r.iridescence>0&&(l.iridescence.value=r.iridescence,l.iridescenceIOR.value=r.iridescenceIOR,l.iridescenceThicknessMinimum.value=r.iridescenceThicknessRange[0],l.iridescenceThicknessMaximum.value=r.iridescenceThicknessRange[1],r.iridescenceMap&&(l.iridescenceMap.value=r.iridescenceMap,t(r.iridescenceMap,l.iridescenceMapTransform)),r.iridescenceThicknessMap&&(l.iridescenceThicknessMap.value=r.iridescenceThicknessMap,t(r.iridescenceThicknessMap,l.iridescenceThicknessMapTransform))),r.transmission>0&&(l.transmission.value=r.transmission,l.transmissionSamplerMap.value=y.texture,l.transmissionSamplerSize.value.set(y.width,y.height),r.transmissionMap&&(l.transmissionMap.value=r.transmissionMap,t(r.transmissionMap,l.transmissionMapTransform)),l.thickness.value=r.thickness,r.thicknessMap&&(l.thicknessMap.value=r.thicknessMap,t(r.thicknessMap,l.thicknessMapTransform)),l.attenuationDistance.value=r.attenuationDistance,l.attenuationColor.value.copy(r.attenuationColor)),r.anisotropy>0&&(l.anisotropyVector.value.set(r.anisotropy*Math.cos(r.anisotropyRotation),r.anisotropy*Math.sin(r.anisotropyRotation)),r.anisotropyMap&&(l.anisotropyMap.value=r.anisotropyMap,t(r.anisotropyMap,l.anisotropyMapTransform))),l.specularIntensity.value=r.specularIntensity,l.specularColor.value.copy(r.specularColor),r.specularColorMap&&(l.specularColorMap.value=r.specularColorMap,t(r.specularColorMap,l.specularColorMapTransform)),r.specularIntensityMap&&(l.specularIntensityMap.value=r.specularIntensityMap,t(r.specularIntensityMap,l.specularIntensityMapTransform))}function U(l,r){r.matcap&&(l.matcap.value=r.matcap)}function b(l,r){const y=n.get(r).light;l.referencePosition.value.setFromMatrixPosition(y.matrixWorld),l.nearDistance.value=y.shadow.camera.near,l.farDistance.value=y.shadow.camera.far}return{refreshFogUniforms:i,refreshMaterialUniforms:s}}function rd(e,n,t,i){let s={},a={},h=[];const f=e.getParameter(e.MAX_UNIFORM_BUFFER_BINDINGS);function P(y,A){const g=A.program;i.uniformBlockBinding(y,g)}function v(y,A){let g=s[y.id];g===void 0&&(U(y),g=D(y),s[y.id]=g,y.addEventListener("dispose",l));const w=A.program;i.updateUBOMapping(y,w);const S=n.render.frame;a[y.id]!==S&&(m(y),a[y.id]=S)}function D(y){const A=T();y.__bindingPointIndex=A;const g=e.createBuffer(),w=y.__size,S=y.usage;return e.bindBuffer(e.UNIFORM_BUFFER,g),e.bufferData(e.UNIFORM_BUFFER,w,S),e.bindBuffer(e.UNIFORM_BUFFER,null),e.bindBufferBase(e.UNIFORM_BUFFER,A,g),g}function T(){for(let y=0;y<f;y++)if(h.indexOf(y)===-1)return h.push(y),y;return console.error("THREE.WebGLRenderer: Maximum number of simultaneously usable uniforms groups reached."),0}function m(y){const A=s[y.id],g=y.uniforms,w=y.__cache;e.bindBuffer(e.UNIFORM_BUFFER,A);for(let S=0,R=g.length;S<R;S++){const N=Array.isArray(g[S])?g[S]:[g[S]];for(let p=0,d=N.length;p<d;p++){const M=N[p];if(_(M,S,p,w)===!0){const H=M.__offset,G=Array.isArray(M.value)?M.value:[M.value];let z=0;for(let Z=0;Z<G.length;Z++){const W=G[Z],j=b(W);typeof W=="number"||typeof W=="boolean"?(M.__data[0]=W,e.bufferSubData(e.UNIFORM_BUFFER,H+z,M.__data)):W.isMatrix3?(M.__data[0]=W.elements[0],M.__data[1]=W.elements[1],M.__data[2]=W.elements[2],M.__data[3]=0,M.__data[4]=W.elements[3],M.__data[5]=W.elements[4],M.__data[6]=W.elements[5],M.__data[7]=0,M.__data[8]=W.elements[6],M.__data[9]=W.elements[7],M.__data[10]=W.elements[8],M.__data[11]=0):(W.toArray(M.__data,z),z+=j.storage/Float32Array.BYTES_PER_ELEMENT)}e.bufferSubData(e.UNIFORM_BUFFER,H,M.__data)}}}e.bindBuffer(e.UNIFORM_BUFFER,null)}function _(y,A,g,w){const S=y.value,R=A+"_"+g;if(w[R]===void 0)return typeof S=="number"||typeof S=="boolean"?w[R]=S:w[R]=S.clone(),!0;{const N=w[R];if(typeof S=="number"||typeof S=="boolean"){if(N!==S)return w[R]=S,!0}else if(N.equals(S)===!1)return N.copy(S),!0}return!1}function U(y){const A=y.uniforms;let g=0;const w=16;for(let R=0,N=A.length;R<N;R++){const p=Array.isArray(A[R])?A[R]:[A[R]];for(let d=0,M=p.length;d<M;d++){const H=p[d],G=Array.isArray(H.value)?H.value:[H.value];for(let z=0,Z=G.length;z<Z;z++){const W=G[z],j=b(W),V=g%w,pe=V%j.boundary,Se=V+pe;g+=pe,Se!==0&&w-Se<j.storage&&(g+=w-Se),H.__data=new Float32Array(j.storage/Float32Array.BYTES_PER_ELEMENT),H.__offset=g,g+=j.storage}}}const S=g%w;return S>0&&(g+=w-S),y.__size=g,y.__cache={},this}function b(y){const A={boundary:0,storage:0};return typeof y=="number"||typeof y=="boolean"?(A.boundary=4,A.storage=4):y.isVector2?(A.boundary=8,A.storage=8):y.isVector3||y.isColor?(A.boundary=16,A.storage=12):y.isVector4?(A.boundary=16,A.storage=16):y.isMatrix3?(A.boundary=48,A.storage=48):y.isMatrix4?(A.boundary=64,A.storage=64):y.isTexture?console.warn("THREE.WebGLRenderer: Texture samplers can not be part of an uniforms group."):console.warn("THREE.WebGLRenderer: Unsupported uniform value type.",y),A}function l(y){const A=y.target;A.removeEventListener("dispose",l);const g=h.indexOf(A.__bindingPointIndex);h.splice(g,1),e.deleteBuffer(s[A.id]),delete s[A.id],delete a[A.id]}function r(){for(const y in s)e.deleteBuffer(s[y]);h=[],s={},a={}}return{bind:P,update:v,dispose:r}}class ad{constructor(n={}){const{canvas:t=Wr(),context:i=null,depth:s=!0,stencil:a=!1,alpha:h=!1,antialias:f=!1,premultipliedAlpha:P=!0,preserveDrawingBuffer:v=!1,powerPreference:D="default",failIfMajorPerformanceCaveat:T=!1,reverseDepthBuffer:m=!1}=n;this.isWebGLRenderer=!0;let _;if(i!==null){if(typeof WebGLRenderingContext<"u"&&i instanceof WebGLRenderingContext)throw new Error("THREE.WebGLRenderer: WebGL 1 is not supported since r163.");_=i.getContextAttributes().alpha}else _=h;const U=new Uint32Array(4),b=new Int32Array(4);let l=null,r=null;const y=[],A=[];this.domElement=t,this.debug={checkShaderErrors:!0,onShaderError:null},this.autoClear=!0,this.autoClearColor=!0,this.autoClearDepth=!0,this.autoClearStencil=!0,this.sortObjects=!0,this.clippingPlanes=[],this.localClippingEnabled=!1,this._outputColorSpace=hr,this.toneMapping=At,this.toneMappingExposure=1;const g=this;let w=!1,S=0,R=0,N=null,p=-1,d=null;const M=new ft,H=new ft;let G=null;const z=new Xe(0);let Z=0,W=t.width,j=t.height,V=1,pe=null,Se=null;const Le=new ft(0,0,W,j),Ge=new ft(0,0,W,j);let Ze=!1;const X=new mr;let J=!1,ue=!1;const ie=new kt,Me=new kt,Re=new ke,Ue=new ft,$e={background:null,fog:null,environment:null,overrideMaterial:null,isScene:!0};let ye=!1;function je(){return N===null?V:1}let E=i;function ut(c,C){return t.getContext(c,C)}try{const c={alpha:!0,depth:s,stencil:a,antialias:f,premultipliedAlpha:P,preserveDrawingBuffer:v,powerPreference:D,failIfMajorPerformanceCaveat:T};if("setAttribute"in t&&t.setAttribute("data-engine",`three.js r${Xr}`),t.addEventListener("webglcontextlost",q,!1),t.addEventListener("webglcontextrestored",oe,!1),t.addEventListener("webglcontextcreationerror",ae,!1),E===null){const C="webgl2";if(E=ut(C,c),E===null)throw ut(C)?new Error("Error creating WebGL context with your selected attributes."):new Error("Error creating WebGL context.")}}catch(c){throw console.error("THREE.WebGLRenderer: "+c.message),c}let De,we,me,Ye,_e,u,o,I,Y,K,k,he,re,ce,Ne,Q,le,Ee,Te,fe,Ie,be,We,x;function te(){De=new pl(E),De.init(),be=new Zf(E,De),we=new sl(E,De,n,be),me=new Kf(E,De),we.reverseDepthBuffer&&m&&me.buffers.depth.setReversed(!0),Ye=new _l(E),_e=new Nf,u=new $f(E,De,me,_e,we,be,Ye),o=new ll(g),I=new ul(g),Y=new xo(E),We=new al(E,Y),K=new hl(E,Y,Ye,We),k=new vl(E,K,Y,Ye),Te=new gl(E,we,u),Q=new cl(_e),he=new yf(g,o,I,De,we,We,Q),re=new id(g,_e),ce=new Ff,Ne=new zf(De),Ee=new rl(g,o,I,me,k,_,P),le=new Yf(g,k,we),x=new rd(E,Ye,we,me),fe=new ol(E,De,Ye),Ie=new ml(E,De,Ye),Ye.programs=he.programs,g.capabilities=we,g.extensions=De,g.properties=_e,g.renderLists=ce,g.shadowMap=le,g.state=me,g.info=Ye}te();const B=new td(g,E);this.xr=B,this.getContext=function(){return E},this.getContextAttributes=function(){return E.getContextAttributes()},this.forceContextLoss=function(){const c=De.get("WEBGL_lose_context");c&&c.loseContext()},this.forceContextRestore=function(){const c=De.get("WEBGL_lose_context");c&&c.restoreContext()},this.getPixelRatio=function(){return V},this.setPixelRatio=function(c){c!==void 0&&(V=c,this.setSize(W,j,!1))},this.getSize=function(c){return c.set(W,j)},this.setSize=function(c,C,O=!0){if(B.isPresenting){console.warn("THREE.WebGLRenderer: Can't change size while VR device is presenting.");return}W=c,j=C,t.width=Math.floor(c*V),t.height=Math.floor(C*V),O===!0&&(t.style.width=c+"px",t.style.height=C+"px"),this.setViewport(0,0,c,C)},this.getDrawingBufferSize=function(c){return c.set(W*V,j*V).floor()},this.setDrawingBufferSize=function(c,C,O){W=c,j=C,V=O,t.width=Math.floor(c*O),t.height=Math.floor(C*O),this.setViewport(0,0,c,C)},this.getCurrentViewport=function(c){return c.copy(M)},this.getViewport=function(c){return c.copy(Le)},this.setViewport=function(c,C,O,F){c.isVector4?Le.set(c.x,c.y,c.z,c.w):Le.set(c,C,O,F),me.viewport(M.copy(Le).multiplyScalar(V).round())},this.getScissor=function(c){return c.copy(Ge)},this.setScissor=function(c,C,O,F){c.isVector4?Ge.set(c.x,c.y,c.z,c.w):Ge.set(c,C,O,F),me.scissor(H.copy(Ge).multiplyScalar(V).round())},this.getScissorTest=function(){return Ze},this.setScissorTest=function(c){me.setScissorTest(Ze=c)},this.setOpaqueSort=function(c){pe=c},this.setTransparentSort=function(c){Se=c},this.getClearColor=function(c){return c.copy(Ee.getClearColor())},this.setClearColor=function(){Ee.setClearColor.apply(Ee,arguments)},this.getClearAlpha=function(){return Ee.getClearAlpha()},this.setClearAlpha=function(){Ee.setClearAlpha.apply(Ee,arguments)},this.clear=function(c=!0,C=!0,O=!0){let F=0;if(c){let L=!1;if(N!==null){const $=N.texture.format;L=$===br||$===Cr||$===Rr}if(L){const $=N.texture.type,ne=$===It||$===rn||$===Sn||$===nn||$===Sr||$===Mr,se=Ee.getClearColor(),de=Ee.getClearAlpha(),xe=se.r,Ae=se.g,ge=se.b;ne?(U[0]=xe,U[1]=Ae,U[2]=ge,U[3]=de,E.clearBufferuiv(E.COLOR,0,U)):(b[0]=xe,b[1]=Ae,b[2]=ge,b[3]=de,E.clearBufferiv(E.COLOR,0,b))}else F|=E.COLOR_BUFFER_BIT}C&&(F|=E.DEPTH_BUFFER_BIT),O&&(F|=E.STENCIL_BUFFER_BIT,this.state.buffers.stencil.setMask(4294967295)),E.clear(F)},this.clearColor=function(){this.clear(!0,!1,!1)},this.clearDepth=function(){this.clear(!1,!0,!1)},this.clearStencil=function(){this.clear(!1,!1,!0)},this.dispose=function(){t.removeEventListener("webglcontextlost",q,!1),t.removeEventListener("webglcontextrestored",oe,!1),t.removeEventListener("webglcontextcreationerror",ae,!1),Ee.dispose(),ce.dispose(),Ne.dispose(),_e.dispose(),o.dispose(),I.dispose(),k.dispose(),We.dispose(),x.dispose(),he.dispose(),B.dispose(),B.removeEventListener("sessionstart",jn),B.removeEventListener("sessionend",ei),Rt.stop()};function q(c){c.preventDefault(),console.log("THREE.WebGLRenderer: Context Lost."),w=!0}function oe(){console.log("THREE.WebGLRenderer: Context Restored."),w=!1;const c=Ye.autoReset,C=le.enabled,O=le.autoUpdate,F=le.needsUpdate,L=le.type;te(),Ye.autoReset=c,le.enabled=C,le.autoUpdate=O,le.needsUpdate=F,le.type=L}function ae(c){console.error("THREE.WebGLRenderer: A WebGL context could not be created. Reason: ",c.statusMessage)}function Ce(c){const C=c.target;C.removeEventListener("dispose",Ce),Qe(C)}function Qe(c){ot(c),_e.remove(c)}function ot(c){const C=_e.get(c).programs;C!==void 0&&(C.forEach(function(O){he.releaseProgram(O)}),c.isShaderMaterial&&he.releaseShaderCache(c))}this.renderBufferDirect=function(c,C,O,F,L,$){C===null&&(C=$e);const ne=L.isMesh&&L.matrixWorld.determinant()<0,se=Br(c,C,O,F,L);me.setMaterial(F,ne);let de=O.index,xe=1;if(F.wireframe===!0){if(de=K.getWireframeAttribute(O),de===void 0)return;xe=2}const Ae=O.drawRange,ge=O.attributes.position;let Oe=Ae.start*xe,He=(Ae.start+Ae.count)*xe;$!==null&&(Oe=Math.max(Oe,$.start*xe),He=Math.min(He,($.start+$.count)*xe)),de!==null?(Oe=Math.max(Oe,0),He=Math.min(He,de.count)):ge!=null&&(Oe=Math.max(Oe,0),He=Math.min(He,ge.count));const et=He-Oe;if(et<0||et===1/0)return;We.setup(L,F,se,O,de);let Je,Fe=fe;if(de!==null&&(Je=Y.get(de),Fe=Ie,Fe.setIndex(Je)),L.isMesh)F.wireframe===!0?(me.setLineWidth(F.wireframeLinewidth*je()),Fe.setMode(E.LINES)):Fe.setMode(E.TRIANGLES);else if(L.isLine){let ve=F.linewidth;ve===void 0&&(ve=1),me.setLineWidth(ve*je()),L.isLineSegments?Fe.setMode(E.LINES):L.isLineLoop?Fe.setMode(E.LINE_LOOP):Fe.setMode(E.LINE_STRIP)}else L.isPoints?Fe.setMode(E.POINTS):L.isSprite&&Fe.setMode(E.TRIANGLES);if(L.isBatchedMesh)if(L._multiDrawInstances!==null)Fe.renderMultiDrawInstances(L._multiDrawStarts,L._multiDrawCounts,L._multiDrawCount,L._multiDrawInstances);else if(De.get("WEBGL_multi_draw"))Fe.renderMultiDraw(L._multiDrawStarts,L._multiDrawCounts,L._multiDrawCount);else{const ve=L._multiDrawStarts,at=L._multiDrawCounts,Ve=L._multiDrawCount,Et=de?Y.get(de).bytesPerElement:1,Nt=_e.get(F).currentProgram.getUniforms();for(let dt=0;dt<Ve;dt++)Nt.setValue(E,"_gl_DrawID",dt),Fe.render(ve[dt]/Et,at[dt])}else if(L.isInstancedMesh)Fe.renderInstances(Oe,et,L.count);else if(O.isInstancedBufferGeometry){const ve=O._maxInstanceCount!==void 0?O._maxInstanceCount:1/0,at=Math.min(O.instanceCount,ve);Fe.renderInstances(Oe,et,at)}else Fe.render(Oe,et)};function ze(c,C,O){c.transparent===!0&&c.side===mt&&c.forceSinglePass===!1?(c.side=gt,c.needsUpdate=!0,cn(c,C,O),c.side=tn,c.needsUpdate=!0,cn(c,C,O),c.side=mt):cn(c,C,O)}this.compile=function(c,C,O=null){O===null&&(O=c),r=Ne.get(O),r.init(C),A.push(r),O.traverseVisible(function(L){L.isLight&&L.layers.test(C.layers)&&(r.pushLight(L),L.castShadow&&r.pushShadow(L))}),c!==O&&c.traverseVisible(function(L){L.isLight&&L.layers.test(C.layers)&&(r.pushLight(L),L.castShadow&&r.pushShadow(L))}),r.setupLights();const F=new Set;return c.traverse(function(L){if(!(L.isMesh||L.isPoints||L.isLine||L.isSprite))return;const $=L.material;if($)if(Array.isArray($))for(let ne=0;ne<$.length;ne++){const se=$[ne];ze(se,O,L),F.add(se)}else ze($,O,L),F.add($)}),A.pop(),r=null,F},this.compileAsync=function(c,C,O=null){const F=this.compile(c,C,O);return new Promise(L=>{function $(){if(F.forEach(function(ne){_e.get(ne).currentProgram.isReady()&&F.delete(ne)}),F.size===0){L(c);return}setTimeout($,10)}De.get("KHR_parallel_shader_compile")!==null?$():setTimeout($,10)})};let vt=null;function Mt(c){vt&&vt(c)}function jn(){Rt.stop()}function ei(){Rt.start()}const Rt=new Ir;Rt.setAnimationLoop(Mt),typeof self<"u"&&Rt.setContext(self),this.setAnimationLoop=function(c){vt=c,B.setAnimationLoop(c),c===null?Rt.stop():Rt.start()},B.addEventListener("sessionstart",jn),B.addEventListener("sessionend",ei),this.render=function(c,C){if(C!==void 0&&C.isCamera!==!0){console.error("THREE.WebGLRenderer.render: camera is not an instance of THREE.Camera.");return}if(w===!0)return;if(c.matrixWorldAutoUpdate===!0&&c.updateMatrixWorld(),C.parent===null&&C.matrixWorldAutoUpdate===!0&&C.updateMatrixWorld(),B.enabled===!0&&B.isPresenting===!0&&(B.cameraAutoUpdate===!0&&B.updateCamera(C),C=B.getCamera()),c.isScene===!0&&c.onBeforeRender(g,c,C,N),r=Ne.get(c,A.length),r.init(C),A.push(r),Me.multiplyMatrices(C.projectionMatrix,C.matrixWorldInverse),X.setFromProjectionMatrix(Me),ue=this.localClippingEnabled,J=Q.init(this.clippingPlanes,ue),l=ce.get(c,y.length),l.init(),y.push(l),B.enabled===!0&&B.isPresenting===!0){const $=g.xr.getDepthSensingMesh();$!==null&&Rn($,C,-1/0,g.sortObjects)}Rn(c,C,0,g.sortObjects),l.finish(),g.sortObjects===!0&&l.sort(pe,Se),ye=B.enabled===!1||B.isPresenting===!1||B.hasDepthSensing()===!1,ye&&Ee.addToRenderList(l,c),this.info.render.frame++,J===!0&&Q.beginShadows();const O=r.state.shadowsArray;le.render(O,c,C),J===!0&&Q.endShadows(),this.info.autoReset===!0&&this.info.reset();const F=l.opaque,L=l.transmissive;if(r.setupLights(),C.isArrayCamera){const $=C.cameras;if(L.length>0)for(let ne=0,se=$.length;ne<se;ne++){const de=$[ne];ni(F,L,c,de)}ye&&Ee.render(c);for(let ne=0,se=$.length;ne<se;ne++){const de=$[ne];ti(l,c,de,de.viewport)}}else L.length>0&&ni(F,L,c,C),ye&&Ee.render(c),ti(l,c,C);N!==null&&(u.updateMultisampleRenderTarget(N),u.updateRenderTargetMipmap(N)),c.isScene===!0&&c.onAfterRender(g,c,C),We.resetDefaultState(),p=-1,d=null,A.pop(),A.length>0?(r=A[A.length-1],J===!0&&Q.setGlobalState(g.clippingPlanes,r.state.camera)):r=null,y.pop(),y.length>0?l=y[y.length-1]:l=null};function Rn(c,C,O,F){if(c.visible===!1)return;if(c.layers.test(C.layers)){if(c.isGroup)O=c.renderOrder;else if(c.isLOD)c.autoUpdate===!0&&c.update(C);else if(c.isLight)r.pushLight(c),c.castShadow&&r.pushShadow(c);else if(c.isSprite){if(!c.frustumCulled||X.intersectsSprite(c)){F&&Ue.setFromMatrixPosition(c.matrixWorld).applyMatrix4(Me);const ne=k.update(c),se=c.material;se.visible&&l.push(c,ne,se,O,Ue.z,null)}}else if((c.isMesh||c.isLine||c.isPoints)&&(!c.frustumCulled||X.intersectsObject(c))){const ne=k.update(c),se=c.material;if(F&&(c.boundingSphere!==void 0?(c.boundingSphere===null&&c.computeBoundingSphere(),Ue.copy(c.boundingSphere.center)):(ne.boundingSphere===null&&ne.computeBoundingSphere(),Ue.copy(ne.boundingSphere.center)),Ue.applyMatrix4(c.matrixWorld).applyMatrix4(Me)),Array.isArray(se)){const de=ne.groups;for(let xe=0,Ae=de.length;xe<Ae;xe++){const ge=de[xe],Oe=se[ge.materialIndex];Oe&&Oe.visible&&l.push(c,ne,Oe,O,Ue.z,ge)}}else se.visible&&l.push(c,ne,se,O,Ue.z,null)}}const $=c.children;for(let ne=0,se=$.length;ne<se;ne++)Rn($[ne],C,O,F)}function ti(c,C,O,F){const L=c.opaque,$=c.transmissive,ne=c.transparent;r.setupLightsView(O),J===!0&&Q.setGlobalState(g.clippingPlanes,O),F&&me.viewport(M.copy(F)),L.length>0&&sn(L,C,O),$.length>0&&sn($,C,O),ne.length>0&&sn(ne,C,O),me.buffers.depth.setTest(!0),me.buffers.depth.setMask(!0),me.buffers.color.setMask(!0),me.setPolygonOffset(!1)}function ni(c,C,O,F){if((O.isScene===!0?O.overrideMaterial:null)!==null)return;r.state.transmissionRenderTarget[F.id]===void 0&&(r.state.transmissionRenderTarget[F.id]=new zt(1,1,{generateMipmaps:!0,type:De.has("EXT_color_buffer_half_float")||De.has("EXT_color_buffer_float")?Tn:It,minFilter:Jt,samples:4,stencilBuffer:a,resolveDepthBuffer:!1,resolveStencilBuffer:!1,colorSpace:tt.workingColorSpace}));const $=r.state.transmissionRenderTarget[F.id],ne=F.viewport||M;$.setSize(ne.z,ne.w);const se=g.getRenderTarget();g.setRenderTarget($),g.getClearColor(z),Z=g.getClearAlpha(),Z<1&&g.setClearColor(16777215,.5),g.clear(),ye&&Ee.render(O);const de=g.toneMapping;g.toneMapping=At;const xe=F.viewport;if(F.viewport!==void 0&&(F.viewport=void 0),r.setupLightsView(F),J===!0&&Q.setGlobalState(g.clippingPlanes,F),sn(c,O,F),u.updateMultisampleRenderTarget($),u.updateRenderTargetMipmap($),De.has("WEBGL_multisampled_render_to_texture")===!1){let Ae=!1;for(let ge=0,Oe=C.length;ge<Oe;ge++){const He=C[ge],et=He.object,Je=He.geometry,Fe=He.material,ve=He.group;if(Fe.side===mt&&et.layers.test(F.layers)){const at=Fe.side;Fe.side=gt,Fe.needsUpdate=!0,ii(et,O,F,Je,Fe,ve),Fe.side=at,Fe.needsUpdate=!0,Ae=!0}}Ae===!0&&(u.updateMultisampleRenderTarget($),u.updateRenderTargetMipmap($))}g.setRenderTarget(se),g.setClearColor(z,Z),xe!==void 0&&(F.viewport=xe),g.toneMapping=de}function sn(c,C,O){const F=C.isScene===!0?C.overrideMaterial:null;for(let L=0,$=c.length;L<$;L++){const ne=c[L],se=ne.object,de=ne.geometry,xe=F===null?ne.material:F,Ae=ne.group;se.layers.test(O.layers)&&ii(se,C,O,de,xe,Ae)}}function ii(c,C,O,F,L,$){c.onBeforeRender(g,C,O,F,L,$),c.modelViewMatrix.multiplyMatrices(O.matrixWorldInverse,c.matrixWorld),c.normalMatrix.getNormalMatrix(c.modelViewMatrix),L.onBeforeRender(g,C,O,F,c,$),L.transparent===!0&&L.side===mt&&L.forceSinglePass===!1?(L.side=gt,L.needsUpdate=!0,g.renderBufferDirect(O,C,F,L,c,$),L.side=tn,L.needsUpdate=!0,g.renderBufferDirect(O,C,F,L,c,$),L.side=mt):g.renderBufferDirect(O,C,F,L,c,$),c.onAfterRender(g,C,O,F,L,$)}function cn(c,C,O){C.isScene!==!0&&(C=$e);const F=_e.get(c),L=r.state.lights,$=r.state.shadowsArray,ne=L.state.version,se=he.getParameters(c,L.state,$,C,O),de=he.getProgramCacheKey(se);let xe=F.programs;F.environment=c.isMeshStandardMaterial?C.environment:null,F.fog=C.fog,F.envMap=(c.isMeshStandardMaterial?I:o).get(c.envMap||F.environment),F.envMapRotation=F.environment!==null&&c.envMap===null?C.environmentRotation:c.envMapRotation,xe===void 0&&(c.addEventListener("dispose",Ce),xe=new Map,F.programs=xe);let Ae=xe.get(de);if(Ae!==void 0){if(F.currentProgram===Ae&&F.lightsStateVersion===ne)return ai(c,se),Ae}else se.uniforms=he.getUniforms(c),c.onBeforeCompile(se,g),Ae=he.acquireProgram(se,de),xe.set(de,Ae),F.uniforms=se.uniforms;const ge=F.uniforms;return(!c.isShaderMaterial&&!c.isRawShaderMaterial||c.clipping===!0)&&(ge.clippingPlanes=Q.uniform),ai(c,se),F.needsLights=Hr(c),F.lightsStateVersion=ne,F.needsLights&&(ge.ambientLightColor.value=L.state.ambient,ge.lightProbe.value=L.state.probe,ge.directionalLights.value=L.state.directional,ge.directionalLightShadows.value=L.state.directionalShadow,ge.spotLights.value=L.state.spot,ge.spotLightShadows.value=L.state.spotShadow,ge.rectAreaLights.value=L.state.rectArea,ge.ltc_1.value=L.state.rectAreaLTC1,ge.ltc_2.value=L.state.rectAreaLTC2,ge.pointLights.value=L.state.point,ge.pointLightShadows.value=L.state.pointShadow,ge.hemisphereLights.value=L.state.hemi,ge.directionalShadowMap.value=L.state.directionalShadowMap,ge.directionalShadowMatrix.value=L.state.directionalShadowMatrix,ge.spotShadowMap.value=L.state.spotShadowMap,ge.spotLightMatrix.value=L.state.spotLightMatrix,ge.spotLightMap.value=L.state.spotLightMap,ge.pointShadowMap.value=L.state.pointShadowMap,ge.pointShadowMatrix.value=L.state.pointShadowMatrix),F.currentProgram=Ae,F.uniformsList=null,Ae}function ri(c){if(c.uniformsList===null){const C=c.currentProgram.getUniforms();c.uniformsList=gn.seqWithValue(C.seq,c.uniforms)}return c.uniformsList}function ai(c,C){const O=_e.get(c);O.outputColorSpace=C.outputColorSpace,O.batching=C.batching,O.batchingColor=C.batchingColor,O.instancing=C.instancing,O.instancingColor=C.instancingColor,O.instancingMorph=C.instancingMorph,O.skinning=C.skinning,O.morphTargets=C.morphTargets,O.morphNormals=C.morphNormals,O.morphColors=C.morphColors,O.morphTargetsCount=C.morphTargetsCount,O.numClippingPlanes=C.numClippingPlanes,O.numIntersection=C.numClipIntersection,O.vertexAlphas=C.vertexAlphas,O.vertexTangents=C.vertexTangents,O.toneMapping=C.toneMapping}function Br(c,C,O,F,L){C.isScene!==!0&&(C=$e),u.resetTextureUnits();const $=C.fog,ne=F.isMeshStandardMaterial?C.environment:null,se=N===null?g.outputColorSpace:N.isXRRenderTarget===!0?N.texture.colorSpace:on,de=(F.isMeshStandardMaterial?I:o).get(F.envMap||ne),xe=F.vertexColors===!0&&!!O.attributes.color&&O.attributes.color.itemSize===4,Ae=!!O.attributes.tangent&&(!!F.normalMap||F.anisotropy>0),ge=!!O.morphAttributes.position,Oe=!!O.morphAttributes.normal,He=!!O.morphAttributes.color;let et=At;F.toneMapped&&(N===null||N.isXRRenderTarget===!0)&&(et=g.toneMapping);const Je=O.morphAttributes.position||O.morphAttributes.normal||O.morphAttributes.color,Fe=Je!==void 0?Je.length:0,ve=_e.get(F),at=r.state.lights;if(J===!0&&(ue===!0||c!==d)){const st=c===d&&F.id===p;Q.setState(F,c,st)}let Ve=!1;F.version===ve.__version?(ve.needsLights&&ve.lightsStateVersion!==at.state.version||ve.outputColorSpace!==se||L.isBatchedMesh&&ve.batching===!1||!L.isBatchedMesh&&ve.batching===!0||L.isBatchedMesh&&ve.batchingColor===!0&&L.colorTexture===null||L.isBatchedMesh&&ve.batchingColor===!1&&L.colorTexture!==null||L.isInstancedMesh&&ve.instancing===!1||!L.isInstancedMesh&&ve.instancing===!0||L.isSkinnedMesh&&ve.skinning===!1||!L.isSkinnedMesh&&ve.skinning===!0||L.isInstancedMesh&&ve.instancingColor===!0&&L.instanceColor===null||L.isInstancedMesh&&ve.instancingColor===!1&&L.instanceColor!==null||L.isInstancedMesh&&ve.instancingMorph===!0&&L.morphTexture===null||L.isInstancedMesh&&ve.instancingMorph===!1&&L.morphTexture!==null||ve.envMap!==de||F.fog===!0&&ve.fog!==$||ve.numClippingPlanes!==void 0&&(ve.numClippingPlanes!==Q.numPlanes||ve.numIntersection!==Q.numIntersection)||ve.vertexAlphas!==xe||ve.vertexTangents!==Ae||ve.morphTargets!==ge||ve.morphNormals!==Oe||ve.morphColors!==He||ve.toneMapping!==et||ve.morphTargetsCount!==Fe)&&(Ve=!0):(Ve=!0,ve.__version=F.version);let Et=ve.currentProgram;Ve===!0&&(Et=cn(F,C,L));let Nt=!1,dt=!1,Yt=!1;const Ke=Et.getUniforms(),pt=ve.uniforms;if(me.useProgram(Et.program)&&(Nt=!0,dt=!0,Yt=!0),F.id!==p&&(p=F.id,dt=!0),Nt||d!==c){me.buffers.depth.getReversed()?(ie.copy(c.projectionMatrix),Yr(ie),qr(ie),Ke.setValue(E,"projectionMatrix",ie)):Ke.setValue(E,"projectionMatrix",c.projectionMatrix),Ke.setValue(E,"viewMatrix",c.matrixWorldInverse);const ct=Ke.map.cameraPosition;ct!==void 0&&ct.setValue(E,Re.setFromMatrixPosition(c.matrixWorld)),we.logarithmicDepthBuffer&&Ke.setValue(E,"logDepthBufFC",2/(Math.log(c.far+1)/Math.LN2)),(F.isMeshPhongMaterial||F.isMeshToonMaterial||F.isMeshLambertMaterial||F.isMeshBasicMaterial||F.isMeshStandardMaterial||F.isShaderMaterial)&&Ke.setValue(E,"isOrthographic",c.isOrthographicCamera===!0),d!==c&&(d=c,dt=!0,Yt=!0)}if(L.isSkinnedMesh){Ke.setOptional(E,L,"bindMatrix"),Ke.setOptional(E,L,"bindMatrixInverse");const st=L.skeleton;st&&(st.boneTexture===null&&st.computeBoneTexture(),Ke.setValue(E,"boneTexture",st.boneTexture,u))}L.isBatchedMesh&&(Ke.setOptional(E,L,"batchingTexture"),Ke.setValue(E,"batchingTexture",L._matricesTexture,u),Ke.setOptional(E,L,"batchingIdTexture"),Ke.setValue(E,"batchingIdTexture",L._indirectTexture,u),Ke.setOptional(E,L,"batchingColorTexture"),L._colorsTexture!==null&&Ke.setValue(E,"batchingColorTexture",L._colorsTexture,u));const ht=O.morphAttributes;if((ht.position!==void 0||ht.normal!==void 0||ht.color!==void 0)&&Te.update(L,O,Et),(dt||ve.receiveShadow!==L.receiveShadow)&&(ve.receiveShadow=L.receiveShadow,Ke.setValue(E,"receiveShadow",L.receiveShadow)),F.isMeshGouraudMaterial&&F.envMap!==null&&(pt.envMap.value=de,pt.flipEnvMap.value=de.isCubeTexture&&de.isRenderTargetTexture===!1?-1:1),F.isMeshStandardMaterial&&F.envMap===null&&C.environment!==null&&(pt.envMapIntensity.value=C.environmentIntensity),dt&&(Ke.setValue(E,"toneMappingExposure",g.toneMappingExposure),ve.needsLights&&Gr(pt,Yt),$&&F.fog===!0&&re.refreshFogUniforms(pt,$),re.refreshMaterialUniforms(pt,F,V,j,r.state.transmissionRenderTarget[c.id]),gn.upload(E,ri(ve),pt,u)),F.isShaderMaterial&&F.uniformsNeedUpdate===!0&&(gn.upload(E,ri(ve),pt,u),F.uniformsNeedUpdate=!1),F.isSpriteMaterial&&Ke.setValue(E,"center",L.center),Ke.setValue(E,"modelViewMatrix",L.modelViewMatrix),Ke.setValue(E,"normalMatrix",L.normalMatrix),Ke.setValue(E,"modelMatrix",L.matrixWorld),F.isShaderMaterial||F.isRawShaderMaterial){const st=F.uniformsGroups;for(let ct=0,Cn=st.length;ct<Cn;ct++){const Ct=st[ct];x.update(Ct,Et),x.bind(Ct,Et)}}return Et}function Gr(c,C){c.ambientLightColor.needsUpdate=C,c.lightProbe.needsUpdate=C,c.directionalLights.needsUpdate=C,c.directionalLightShadows.needsUpdate=C,c.pointLights.needsUpdate=C,c.pointLightShadows.needsUpdate=C,c.spotLights.needsUpdate=C,c.spotLightShadows.needsUpdate=C,c.rectAreaLights.needsUpdate=C,c.hemisphereLights.needsUpdate=C}function Hr(c){return c.isMeshLambertMaterial||c.isMeshToonMaterial||c.isMeshPhongMaterial||c.isMeshStandardMaterial||c.isShadowMaterial||c.isShaderMaterial&&c.lights===!0}this.getActiveCubeFace=function(){return S},this.getActiveMipmapLevel=function(){return R},this.getRenderTarget=function(){return N},this.setRenderTargetTextures=function(c,C,O){_e.get(c.texture).__webglTexture=C,_e.get(c.depthTexture).__webglTexture=O;const F=_e.get(c);F.__hasExternalTextures=!0,F.__autoAllocateDepthBuffer=O===void 0,F.__autoAllocateDepthBuffer||De.has("WEBGL_multisampled_render_to_texture")===!0&&(console.warn("THREE.WebGLRenderer: Render-to-texture extension was disabled because an external texture was provided"),F.__useRenderToTexture=!1)},this.setRenderTargetFramebuffer=function(c,C){const O=_e.get(c);O.__webglFramebuffer=C,O.__useDefaultFramebuffer=C===void 0},this.setRenderTarget=function(c,C=0,O=0){N=c,S=C,R=O;let F=!0,L=null,$=!1,ne=!1;if(c){const de=_e.get(c);if(de.__useDefaultFramebuffer!==void 0)me.bindFramebuffer(E.FRAMEBUFFER,null),F=!1;else if(de.__webglFramebuffer===void 0)u.setupRenderTarget(c);else if(de.__hasExternalTextures)u.rebindTextures(c,_e.get(c.texture).__webglTexture,_e.get(c.depthTexture).__webglTexture);else if(c.depthBuffer){const ge=c.depthTexture;if(de.__boundDepthTexture!==ge){if(ge!==null&&_e.has(ge)&&(c.width!==ge.image.width||c.height!==ge.image.height))throw new Error("WebGLRenderTarget: Attached DepthTexture is initialized to the incorrect size.");u.setupDepthRenderbuffer(c)}}const xe=c.texture;(xe.isData3DTexture||xe.isDataArrayTexture||xe.isCompressedArrayTexture)&&(ne=!0);const Ae=_e.get(c).__webglFramebuffer;c.isWebGLCubeRenderTarget?(Array.isArray(Ae[C])?L=Ae[C][O]:L=Ae[C],$=!0):c.samples>0&&u.useMultisampledRTT(c)===!1?L=_e.get(c).__webglMultisampledFramebuffer:Array.isArray(Ae)?L=Ae[O]:L=Ae,M.copy(c.viewport),H.copy(c.scissor),G=c.scissorTest}else M.copy(Le).multiplyScalar(V).floor(),H.copy(Ge).multiplyScalar(V).floor(),G=Ze;if(me.bindFramebuffer(E.FRAMEBUFFER,L)&&F&&me.drawBuffers(c,L),me.viewport(M),me.scissor(H),me.setScissorTest(G),$){const de=_e.get(c.texture);E.framebufferTexture2D(E.FRAMEBUFFER,E.COLOR_ATTACHMENT0,E.TEXTURE_CUBE_MAP_POSITIVE_X+C,de.__webglTexture,O)}else if(ne){const de=_e.get(c.texture),xe=C||0;E.framebufferTextureLayer(E.FRAMEBUFFER,E.COLOR_ATTACHMENT0,de.__webglTexture,O||0,xe)}p=-1},this.readRenderTargetPixels=function(c,C,O,F,L,$,ne){if(!(c&&c.isWebGLRenderTarget)){console.error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");return}let se=_e.get(c).__webglFramebuffer;if(c.isWebGLCubeRenderTarget&&ne!==void 0&&(se=se[ne]),se){me.bindFramebuffer(E.FRAMEBUFFER,se);try{const de=c.texture,xe=de.format,Ae=de.type;if(!we.textureFormatReadable(xe)){console.error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not in RGBA or implementation defined format.");return}if(!we.textureTypeReadable(Ae)){console.error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not in UnsignedByteType or implementation defined type.");return}C>=0&&C<=c.width-F&&O>=0&&O<=c.height-L&&E.readPixels(C,O,F,L,be.convert(xe),be.convert(Ae),$)}finally{const de=N!==null?_e.get(N).__webglFramebuffer:null;me.bindFramebuffer(E.FRAMEBUFFER,de)}}},this.readRenderTargetPixelsAsync=async function(c,C,O,F,L,$,ne){if(!(c&&c.isWebGLRenderTarget))throw new Error("THREE.WebGLRenderer.readRenderTargetPixels: renderTarget is not THREE.WebGLRenderTarget.");let se=_e.get(c).__webglFramebuffer;if(c.isWebGLCubeRenderTarget&&ne!==void 0&&(se=se[ne]),se){const de=c.texture,xe=de.format,Ae=de.type;if(!we.textureFormatReadable(xe))throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in RGBA or implementation defined format.");if(!we.textureTypeReadable(Ae))throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: renderTarget is not in UnsignedByteType or implementation defined type.");if(C>=0&&C<=c.width-F&&O>=0&&O<=c.height-L){me.bindFramebuffer(E.FRAMEBUFFER,se);const ge=E.createBuffer();E.bindBuffer(E.PIXEL_PACK_BUFFER,ge),E.bufferData(E.PIXEL_PACK_BUFFER,$.byteLength,E.STREAM_READ),E.readPixels(C,O,F,L,be.convert(xe),be.convert(Ae),0);const Oe=N!==null?_e.get(N).__webglFramebuffer:null;me.bindFramebuffer(E.FRAMEBUFFER,Oe);const He=E.fenceSync(E.SYNC_GPU_COMMANDS_COMPLETE,0);return E.flush(),await Kr(E,He,4),E.bindBuffer(E.PIXEL_PACK_BUFFER,ge),E.getBufferSubData(E.PIXEL_PACK_BUFFER,0,$),E.deleteBuffer(ge),E.deleteSync(He),$}else throw new Error("THREE.WebGLRenderer.readRenderTargetPixelsAsync: requested read bounds are out of range.")}},this.copyFramebufferToTexture=function(c,C=null,O=0){c.isTexture!==!0&&(Ft("WebGLRenderer: copyFramebufferToTexture function signature has changed."),C=arguments[0]||null,c=arguments[1]);const F=Math.pow(2,-O),L=Math.floor(c.image.width*F),$=Math.floor(c.image.height*F),ne=C!==null?C.x:0,se=C!==null?C.y:0;u.setTexture2D(c,0),E.copyTexSubImage2D(E.TEXTURE_2D,O,0,0,ne,se,L,$),me.unbindTexture()};const Vr=E.createFramebuffer(),kr=E.createFramebuffer();this.copyTextureToTexture=function(c,C,O=null,F=null,L=0,$=null){c.isTexture!==!0&&(Ft("WebGLRenderer: copyTextureToTexture function signature has changed."),F=arguments[0]||null,c=arguments[1],C=arguments[2],$=arguments[3]||0,O=null),$===null&&(L!==0?(Ft("WebGLRenderer: copyTextureToTexture function signature has changed to support src and dst mipmap levels."),$=L,L=0):$=0);let ne,se,de,xe,Ae,ge,Oe,He,et;const Je=c.isCompressedTexture?c.mipmaps[$]:c.image;if(O!==null)ne=O.max.x-O.min.x,se=O.max.y-O.min.y,de=O.isBox3?O.max.z-O.min.z:1,xe=O.min.x,Ae=O.min.y,ge=O.isBox3?O.min.z:0;else{const ht=Math.pow(2,-L);ne=Math.floor(Je.width*ht),se=Math.floor(Je.height*ht),c.isDataArrayTexture?de=Je.depth:c.isData3DTexture?de=Math.floor(Je.depth*ht):de=1,xe=0,Ae=0,ge=0}F!==null?(Oe=F.x,He=F.y,et=F.z):(Oe=0,He=0,et=0);const Fe=be.convert(C.format),ve=be.convert(C.type);let at;C.isData3DTexture?(u.setTexture3D(C,0),at=E.TEXTURE_3D):C.isDataArrayTexture||C.isCompressedArrayTexture?(u.setTexture2DArray(C,0),at=E.TEXTURE_2D_ARRAY):(u.setTexture2D(C,0),at=E.TEXTURE_2D),E.pixelStorei(E.UNPACK_FLIP_Y_WEBGL,C.flipY),E.pixelStorei(E.UNPACK_PREMULTIPLY_ALPHA_WEBGL,C.premultiplyAlpha),E.pixelStorei(E.UNPACK_ALIGNMENT,C.unpackAlignment);const Ve=E.getParameter(E.UNPACK_ROW_LENGTH),Et=E.getParameter(E.UNPACK_IMAGE_HEIGHT),Nt=E.getParameter(E.UNPACK_SKIP_PIXELS),dt=E.getParameter(E.UNPACK_SKIP_ROWS),Yt=E.getParameter(E.UNPACK_SKIP_IMAGES);E.pixelStorei(E.UNPACK_ROW_LENGTH,Je.width),E.pixelStorei(E.UNPACK_IMAGE_HEIGHT,Je.height),E.pixelStorei(E.UNPACK_SKIP_PIXELS,xe),E.pixelStorei(E.UNPACK_SKIP_ROWS,Ae),E.pixelStorei(E.UNPACK_SKIP_IMAGES,ge);const Ke=c.isDataArrayTexture||c.isData3DTexture,pt=C.isDataArrayTexture||C.isData3DTexture;if(c.isDepthTexture){const ht=_e.get(c),st=_e.get(C),ct=_e.get(ht.__renderTarget),Cn=_e.get(st.__renderTarget);me.bindFramebuffer(E.READ_FRAMEBUFFER,ct.__webglFramebuffer),me.bindFramebuffer(E.DRAW_FRAMEBUFFER,Cn.__webglFramebuffer);for(let Ct=0;Ct<de;Ct++)Ke&&(E.framebufferTextureLayer(E.READ_FRAMEBUFFER,E.COLOR_ATTACHMENT0,_e.get(c).__webglTexture,L,ge+Ct),E.framebufferTextureLayer(E.DRAW_FRAMEBUFFER,E.COLOR_ATTACHMENT0,_e.get(C).__webglTexture,$,et+Ct)),E.blitFramebuffer(xe,Ae,ne,se,Oe,He,ne,se,E.DEPTH_BUFFER_BIT,E.NEAREST);me.bindFramebuffer(E.READ_FRAMEBUFFER,null),me.bindFramebuffer(E.DRAW_FRAMEBUFFER,null)}else if(L!==0||c.isRenderTargetTexture||_e.has(c)){const ht=_e.get(c),st=_e.get(C);me.bindFramebuffer(E.READ_FRAMEBUFFER,Vr),me.bindFramebuffer(E.DRAW_FRAMEBUFFER,kr);for(let ct=0;ct<de;ct++)Ke?E.framebufferTextureLayer(E.READ_FRAMEBUFFER,E.COLOR_ATTACHMENT0,ht.__webglTexture,L,ge+ct):E.framebufferTexture2D(E.READ_FRAMEBUFFER,E.COLOR_ATTACHMENT0,E.TEXTURE_2D,ht.__webglTexture,L),pt?E.framebufferTextureLayer(E.DRAW_FRAMEBUFFER,E.COLOR_ATTACHMENT0,st.__webglTexture,$,et+ct):E.framebufferTexture2D(E.DRAW_FRAMEBUFFER,E.COLOR_ATTACHMENT0,E.TEXTURE_2D,st.__webglTexture,$),L!==0?E.blitFramebuffer(xe,Ae,ne,se,Oe,He,ne,se,E.COLOR_BUFFER_BIT,E.NEAREST):pt?E.copyTexSubImage3D(at,$,Oe,He,et+ct,xe,Ae,ne,se):E.copyTexSubImage2D(at,$,Oe,He,xe,Ae,ne,se);me.bindFramebuffer(E.READ_FRAMEBUFFER,null),me.bindFramebuffer(E.DRAW_FRAMEBUFFER,null)}else pt?c.isDataTexture||c.isData3DTexture?E.texSubImage3D(at,$,Oe,He,et,ne,se,de,Fe,ve,Je.data):C.isCompressedArrayTexture?E.compressedTexSubImage3D(at,$,Oe,He,et,ne,se,de,Fe,Je.data):E.texSubImage3D(at,$,Oe,He,et,ne,se,de,Fe,ve,Je):c.isDataTexture?E.texSubImage2D(E.TEXTURE_2D,$,Oe,He,ne,se,Fe,ve,Je.data):c.isCompressedTexture?E.compressedTexSubImage2D(E.TEXTURE_2D,$,Oe,He,Je.width,Je.height,Fe,Je.data):E.texSubImage2D(E.TEXTURE_2D,$,Oe,He,ne,se,Fe,ve,Je);E.pixelStorei(E.UNPACK_ROW_LENGTH,Ve),E.pixelStorei(E.UNPACK_IMAGE_HEIGHT,Et),E.pixelStorei(E.UNPACK_SKIP_PIXELS,Nt),E.pixelStorei(E.UNPACK_SKIP_ROWS,dt),E.pixelStorei(E.UNPACK_SKIP_IMAGES,Yt),$===0&&C.generateMipmaps&&E.generateMipmap(at),me.unbindTexture()},this.copyTextureToTexture3D=function(c,C,O=null,F=null,L=0){return c.isTexture!==!0&&(Ft("WebGLRenderer: copyTextureToTexture3D function signature has changed."),O=arguments[0]||null,F=arguments[1]||null,c=arguments[2],C=arguments[3],L=arguments[4]||0),Ft('WebGLRenderer: copyTextureToTexture3D function has been deprecated. Use "copyTextureToTexture" instead.'),this.copyTextureToTexture(c,C,O,F,L)},this.initRenderTarget=function(c){_e.get(c).__webglFramebuffer===void 0&&u.setupRenderTarget(c)},this.initTexture=function(c){c.isCubeTexture?u.setTextureCube(c,0):c.isData3DTexture?u.setTexture3D(c,0):c.isDataArrayTexture||c.isCompressedArrayTexture?u.setTexture2DArray(c,0):u.setTexture2D(c,0),me.unbindTexture()},this.resetState=function(){S=0,R=0,N=null,me.reset(),We.reset()},typeof __THREE_DEVTOOLS__<"u"&&__THREE_DEVTOOLS__.dispatchEvent(new CustomEvent("observe",{detail:this}))}get coordinateSystem(){return $r}get outputColorSpace(){return this._outputColorSpace}set outputColorSpace(n){this._outputColorSpace=n;const t=this.getContext();t.drawingBufferColorspace=tt._getDrawingBufferColorSpace(n),t.unpackColorSpace=tt._getUnpackColorSpace()}}const $t=.001,Zt=(e,n,t)=>Math.min(t,Math.max(n,e)),Qt=e=>Array.isArray(e)&&e.length===2&&e.every(Number.isFinite)?e.map(n=>n/1e3):null;function od(e,n,t){let i=!1;for(let s=0,a=t.length-1;s<t.length;a=s++){const[h,f]=t[s],[P,v]=t[a];f>n!=v>n&&e<(P-h)*(n-f)/(v-f)+h&&(i=!i)}return i}function sd(e){return e.flatMap((n,t)=>{const i=n.map(_=>_[0]),s=n.map(_=>_[1]),a=Math.min(...i),h=Math.max(...i),f=Math.min(...s),P=Math.max(...s);if(h-a<2.7||P-f<2.7)return[];const v=1.75,D=.85,T=a+(h-a)*(t%2?.7:.3),m=f+(P-f)*(t%2?.72:.25);return[-1,0,1].every(_=>[-1,0,1].every(U=>od(T+_*(v/2+.25),m+U*(D/2+.25),n)))?[{id:`furniture-${t+1}`,x:T,z:m,w:v,d:D,kind:t%2?"table":"sofa"}]:[]})}function Dd(e,{height:n=2.8,openingKinds:t={}}={}){if(e.units!=="mm"||!Number.isFinite(n)||n<2||n>6)throw new Error("需要毫米座標及 200 至 600 公分的牆高。");const i=e.walls.flatMap(m=>{const _=Qt(m.start),U=Qt(m.end);if(!_||!U)return[];const b=Math.hypot(U[0]-_[0],U[1]-_[1]);return b<=$t?[]:[{id:m.id,a:_,b:U,length:b,ux:(U[0]-_[0])/b,uz:(U[1]-_[1])/b,thickness:Zt((Number(m.thickness_mm)||150)/1e3,.06,.5),openings:[]}]});if(!i.length)throw new Error("圖面沒有可建立 3D 底圖的牆線。");const s=new mo;for(const m of i)for(const[_,U]of[m.a,m.b])s.expandByPoint(new nt(_,U));if(s.getSize(new nt).toArray().some(m=>m<.05))throw new Error("牆線範圍不足，無法建立空間模型。");const a=[];for(const m of e.openings){if(t[m.id]==="ignore")continue;const _=Qt(m.start),U=Qt(m.end),b=t[m.id]||(m.kind==="door"||m.semantic_type==="door_candidate"?"door":m.kind==="window"?"window":"opening"),l={id:m.id,kind:b,mapped:!1};if(a.push(l),!_||!U||Math.hypot(U[0]-_[0],U[1]-_[1])<=$t)continue;const r=b==="window"?Zt((Number(m.sill_height_mm)||900)/1e3,0,n-.25):0,y=b==="opening"?n:Zt((Number(m.head_height_mm)||2100)/1e3,r+.2,n),A=i.flatMap(S=>{const R=M=>{const H=M[0]-S.a[0],G=M[1]-S.a[1];return[H*S.ux+G*S.uz,Math.abs(H*S.uz-G*S.ux)]},N=R(_),p=R(U),d=Math.min(.22,Math.max(.08,S.thickness*.65));return Math.max(N[1],p[1])<=d?[{wall:S,from:Math.min(N[0],p[0]),to:Math.max(N[0],p[0]),tolerance:d}]:[]}),g=A.filter(({wall:S,from:R,to:N})=>Math.min(S.length,N)-Math.max(0,R)>$t);for(const{wall:S,from:R,to:N}of g)S.openings.push({id:m.id,start:Zt(R,0,S.length),end:Zt(N,0,S.length),sill:r,top:y});const w=A.find(({wall:S,from:R,to:N,tolerance:p})=>Math.min(Math.abs(R),Math.abs(N),Math.abs(R-S.length),Math.abs(N-S.length))<=p);if(!g.length&&w){const S=Math.hypot(U[0]-_[0],U[1]-_[1]);i.push({id:`opening-${m.id}`,a:_,b:U,length:S,ux:(U[0]-_[0])/S,uz:(U[1]-_[1])/S,thickness:w.wall.thickness,openings:[{id:m.id,start:0,end:S,sill:r,top:y}]})}l.mapped=!!(g.length||w)}const h=i.flatMap(m=>{const _=[...new Set([0,m.length,...m.openings.flatMap(({start:U,end:b})=>[U,b])])].sort((U,b)=>U-b);return _.slice(1).flatMap((U,b)=>{const l=_[b],r=(l+U)/2,y=m.openings.filter(w=>w.start<=r&&w.end>=r).sort((w,S)=>w.sill-S.sill),A=[];let g=0;for(const w of y)w.sill-g>$t&&A.push([g,w.sill]),g=Math.max(g,w.top);return n-g>$t&&A.push([g,n]),A.map(([w,S])=>({x:m.a[0]+r*m.ux,z:m.a[1]+r*m.uz,low:w,high:S,length:U-l,thickness:m.thickness,angle:-Math.atan2(m.uz,m.ux),wallId:m.id}))})}),f=e.rooms.map(m=>({name:m.name,points:(m.polygon||[]).map(Qt).filter(Boolean)})).filter(m=>m.points.length>=3),P=f.map(m=>m.points),v=s.getCenter(new nt),D=s.getSize(new nt),T=e.source==="camera_semantic_plan"?e.furniture:sd(P).filter(m=>!h.some(_=>{const U=m.x-_.x,b=m.z-_.z;return Math.abs(Math.cos(_.angle)*U-Math.sin(_.angle)*b)<_.length/2+m.w/2+.1&&Math.abs(Math.sin(_.angle)*U+Math.cos(_.angle)*b)<_.thickness/2+m.d/2+.1}));return{solids:h,rooms:P,footprints:f,furniture:T,center:v.toArray(),span:D.toArray(),openingStatus:a,height:n}}const ur={neutral:{wall:15328476,floor:10061432},oak:{wall:16774370,floor:13015652},stone:{wall:14606300,floor:7634565},sage:{wall:13161927,floor:10913906}};function pr(e,{type:n,view:t,width:i,height:s}){const[a,h]=e.center,[f,P]=e.span,v=i/s,D=Math.max(f/v,P,e.height)*.6;if(n==="plan"||n==="birdseye"){const T=new wr(-D*v,D*v,D,-D,.05,e.height*5);return T.position.set(a,e.height*2,h),T.up.set(0,0,-1),T.lookAt(a,0,h),T}if(n==="perspective"){if(!t||![t.x,t.y,t.direction].every(Number.isFinite)||t.x<0||t.x>100||t.y<0||t.y>100||!zr.includes(t.fov))throw new Error("請在平面圖上指定相機位置與方向。");const T=Math.min(1.6,e.height-.2),m=a+(t.x/50-1)*D*v,_=h+(t.y/50-1)*D,U=Vi.degToRad(t.direction),b=Vi.radToDeg(2*Math.atan(Math.tan(t.fov*Math.PI/360)/v)),l=new en(b,v,.04,Math.max(f,P,e.height)*8);return l.position.set(m,T,_),l.lookAt(m+Math.sin(U),T,_-Math.cos(U)),l}throw new Error("不支援的平面圖相機。")}function wd(e,{type:n,view:t,finish:i="neutral",width:s=1024,height:a=768,surfaceMap:h=!1,patches:f=[]}){if(!Number.isInteger(s)||!Number.isInteger(a)||s<1||a<1)throw new Error("輸出影像尺寸無效。");const P=new _o;P.background=new Xe(h?0:15527918),P.add(new go(16777215,10263445,2));const v=new vo(16774367,2.2);v.position.set(-3,7,-5),P.add(v);const D=ur[i]||ur.neutral,T=h?[]:[dn("plaster",D.wall),dn(i==="stone"?"stone":"wood",D.floor),dn("plaster",6650483),dn("wood",7887937)],m=new Kt({map:T[0]||null,bumpMap:T[0]||null,bumpScale:.018,roughness:.87}),_=new Kt({map:T[1]||null,bumpMap:T[1]||null,bumpScale:.015,side:mt,roughness:.82}),U=new Kt({map:T[2]||null,roughness:.93}),b=new Kt({map:T[2]||null,color:11323580,roughness:.98}),l=new Kt({map:T[3]||null,roughness:.74}),r=[],y=(w,S=0)=>{if(!h)return w;const R=r.length+1,N=new $n({side:mt,toneMapped:!1,color:new Xe().setRGB((R&255)/255,(R>>8&255)/255,S/255)});return r.push(N),N};for(const w of e.solids){if(n!=="perspective"&&w.low>=1.55)continue;const S=h?Array.from({length:6},()=>y(m)):m,R=new _t(new Mn(w.length,w.high-w.low,w.thickness),S);R.position.set(w.x,(w.low+w.high)/2,w.z),R.rotation.y=w.angle,P.add(R),h||R.add(new Eo(new So(R.geometry),new Mo({color:6842723,transparent:!0,opacity:.35})))}for(const w of e.rooms){const S=new Gi(w.map(([N,p])=>new nt(N,-p))),R=new _t(new Hi(S),y(_,1));R.rotation.x=-Math.PI/2,P.add(R)}for(const{x:w,z:S,w:R,d:N,kind:p,head:d}of e.furniture||[]){const M=(H,G,z,Z,W,j,V)=>{const pe=new _t(new Mn(Z,W,j),y(V,2));pe.position.set(w+H,G,S+z),P.add(pe)};if(p==="bed"){M(0,.22,0,R,.44,N,U),M(0,.48,0,R*.98,.14,N*.98,b);const H=d==="left"||d==="right";M(H?(d==="left"?-.34:.34)*R:0,.6,H?0:(d==="bottom"?.34:-.34)*N,R*(H?.23:.72),.1,N*(H?.72:.23),l)}else if(p==="piano")M(0,.49,0,R,.98,N,U),M(0,1,0,R*.88,.05,N*.72,b);else if(p==="platform")M(0,.075,0,R,.15,N,l);else if(p==="sofa"){M(0,.24,0,R,.36,N,U),M(0,.59,-.32,R,.44,.19,U);for(const H of[-1,1])M(H*(R/2-.09),.46,.03,.18,.24,N*.85,U);for(const H of[-1,1])M(H*R*.215,.45,.05,R*.41,.12,N*.67,b)}else if(p==="table"){M(0,.74,0,R,.07,N,l);for(const H of[-1,1])for(const G of[-1,1])M(H*(R/2-.13),.35,G*(N/2-.13),.075,.7,.075,U)}else M(0,.45,0,R,.9,N,l)}const A=[];if(n==="perspective"&&!h){const w=pr(e,{type:"birdseye",width:s,height:a});for(const S of f){const R=new To(S.pixels,S.width,S.height);R.colorSpace=hr,R.magFilter=R.minFilter=Vt,R.needsUpdate=!0,T.push(R);const N=new $n({map:R,transparent:!0,alphaTest:.5,side:mt,depthWrite:!1});A.push(N);for(const p of e.rooms){const d=new Hi(new Gi(p.map(([z,Z])=>new nt(z,-Z)))),M=d.getAttribute("position"),H=d.getAttribute("uv");for(let z=0;z<M.count;z++)H.setXY(z,(M.getX(z)-e.center[0]-w.left)/(w.right-w.left),(-M.getY(z)-e.center[1]+w.top)/(w.top-w.bottom));const G=new _t(d,N);G.rotation.x=-Math.PI/2,G.position.y=.003,G.renderOrder=1+A.length,P.add(G)}}}let g;try{return g=new ad({antialias:!h,preserveDrawingBuffer:!0}),h&&(g.outputColorSpace=on),g.setSize(s,a,!1),g.render(P,pr(e,{type:n,view:t,width:s,height:a})),g.domElement.toDataURL("image/png")}finally{P.traverse(w=>{var S;(S=w.geometry)==null||S.dispose(),w.isLineSegments&&w.material.dispose()}),m.dispose(),_.dispose(),U.dispose(),b.dispose(),l.dispose();for(const w of T)w.dispose();for(const w of A)w.dispose();for(const w of r)w.dispose();g==null||g.dispose(),g==null||g.forceContextLoss()}}export{ur as FLOORPLAN_FINISHES,Dd as buildFloorplanModel,pr as floorplanCamera,wd as renderFloorplanModel};
