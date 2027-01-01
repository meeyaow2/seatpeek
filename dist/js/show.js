// Illustrative stage dressing: screen artwork and simulated performers.
// The figures are inspired by the supplied poster. They are not likenesses.

// Joins coloured parts into one shape, so a whole figure or chair is a single draw.
export function merged(THREE, parts) {
 const list=parts.map(({geometry,color,matrix})=>{const g=geometry.index?geometry.toNonIndexed():geometry.clone();if(matrix)g.applyMatrix4(matrix);return{g,c:new THREE.Color(color),n:g.attributes.position.count}}),total=list.reduce((sum,part)=>sum+part.n,0),shape=new THREE.BufferGeometry(),data={position:new Float32Array(total*3),normal:new Float32Array(total*3),color:new Float32Array(total*3)};let at=0;
 for(const {g,c,n} of list){data.position.set(g.attributes.position.array,at*3);data.normal.set(g.attributes.normal.array,at*3);if(g.attributes.color)data.color.set(g.attributes.color.array,at*3);else for(let i=at;i<at+n;i++){data.color[i*3]=c.r;data.color[i*3+1]=c.g;data.color[i*3+2]=c.b}at+=n}
 for(const name in data)shape.setAttribute(name,new THREE.BufferAttribute(data[name],3));return shape;
}
export function paintScreen(c,w,h,t=0,show=false,theme="generic"){
 const g=c.createLinearGradient(0,0,0,h);g.addColorStop(0,'#060e1c');g.addColorStop(.48,show?'#123f67':'#294963');g.addColorStop(.67,'#74a5b6');g.addColorStop(.68,'#182f45');g.addColorStop(1,'#040b15');c.fillStyle=g;c.fillRect(0,0,w,h);
 // Distant ridges and a luminous central horizon, like the scenic reference.
 for(let layer=0;layer<3;layer++){c.fillStyle=['#253a50','#172c40','#0a1b2e'][layer];c.beginPath();c.moveTo(0,h*.7);for(let i=0;i<=28;i++){const x=i*w/28,y=h*(.60+layer*.045)-Math.sin(i*1.2+layer)*h*.035-Math.abs(Math.sin(i*.41+layer))*h*.065;c.lineTo(x,y)}c.lineTo(w,h);c.lineTo(0,h);c.fill()}
 for(let i=0;i<25;i++){const y=h*.68+i*i*h*.00048;c.strokeStyle=i%3?'#91c5d51a':'#c4e8f52a';c.lineWidth=1;c.beginPath();c.moveTo(0,y);c.lineTo(w,y);c.stroke()}
 for(const side of [-1,1]){c.strokeStyle='#99d4e259';c.lineWidth=w*.002;c.beginPath();c.moveTo(w*.5+side*w*.025,h*.68);c.lineTo(w*.5+side*w*.36,h);c.stroke()}
 for(let i=0;i<44;i++){c.fillStyle='#d6ecff'+(i%3?'65':'a0');c.fillRect((i*137.7)%w,(i*47.4)%(h*.48),i%4?1:2,i%4?1:2)}
 const pulse=show?Math.sin(t*.5)*.025:0;c.fillStyle='#e9f1f6';c.textAlign='center';c.font='400 '+Math.round(h*.125)+'px Georgia';if(theme==='exhorizon'){c.fillText('EXO HORIZON #6',w*.5,h*(.34+pulse));c.font=Math.round(h*.047)+'px Georgia';c.fillText('EXhOrizon',w*.5,h*.44);c.font=Math.round(h*.027)+'px Arial';c.fillText('S I N G A P O R E   I N D O O R   S T A D I U M',w*.5,h*.52)}else{c.fillText('MAIN STAGE',w*.5,h*(.36+pulse));c.font=Math.round(h*.04)+'px Arial';c.fillText('Illustrative screen',w*.5,h*.47)}
 // Fine cabinet-scale pixel lines, rather than a flat block of colour.
 c.fillStyle='#00000013';for(let y=0;y<h;y+=5)c.fillRect(0,y,w,1);
 c.fillStyle='#0000002b';for(let x=0;x<w;x+=64)c.fillRect(x,0,1,h);for(let y=0;y<h;y+=64)c.fillRect(0,y,w,1);
}
// Each figure is modelled once, then shared by every venue and layout.
const figures=[];
export function createPerformer(THREE,index){
 figures[index]||=sculpt(THREE,index);const figure=figures[index].clone();figure.userData.arms=figure.children.filter(part=>part.userData.arm);return figure;
}
function sculpt(THREE, index){
 const g=new THREE.Group(),skin=new THREE.MeshStandardMaterial({color:['#dfb59b','#e3baa0','#e6c0a7','#dbad92','#d9ae95'][index],roughness:.6}),coat=new THREE.MeshStandardMaterial({color:['#182027','#131a20','#20262d','#151e25','#11191f'][index],roughness:.36,metalness:.18}),cloth=new THREE.MeshStandardMaterial({color:'#11151b',roughness:.85}),hair=new THREE.MeshStandardMaterial({color:index===4?'#302724':'#171719',roughness:.5}),metal=new THREE.MeshStandardMaterial({color:'#b9c3ce',metalness:.8,roughness:.25}),white=new THREE.MeshStandardMaterial({color:'#eee4dd'}),dark=new THREE.MeshStandardMaterial({color:'#25201f'}),lip=new THREE.MeshStandardMaterial({color:'#a56d68',roughness:.8});
 const add=(geo,mat,x,y,z,sx=1,sy=1,sz=1,parent=g)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.scale.set(sx,sy,sz);parent.add(m);return m};
 const ell=(mat,x,y,z,a,b,c,parent=g)=>add(new THREE.SphereGeometry(1,8,6),mat,x,y,z,a,b,c,parent);
 const box=(mat,x,y,z,a,b,c,parent=g)=>add(new THREE.BoxGeometry(a,b,c),mat,x,y,z,1,1,1,parent);
 const height=[1.04,1.015,.97,1,1.055][index],faceWidth=[.115,.12,.119,.112,.118][index];
 for(const side of [-1,1]){add(new THREE.CylinderGeometry(.07,.06,.83,10),cloth,side*.105,.48,0);box(coat,side*.105,.07,.06,.16,.14,.31);box(metal,side*.105,.015,.07,.16,.02,.31)}
 add(new THREE.CylinderGeometry(.205,.155,.59,12),coat,0,1.19,0,1,1,.64);ell(coat,0,1.46,0,.235,.08,.135);box(cloth,0,1.34,.13,.13,.36,.015);
 for(const side of [-1,1]){const lapel=box(coat,side*.075,1.39,.145,.075,.28,.025);lapel.rotation.z=side*-.25;box(metal,side*.125,1.17,.135,.005,.28,.008);box(coat,side*.143,1.32,.145,.09,.025,.025);if(index===0||index===4){const tail=box(coat,side*.11,.72,-.03,.21,.62,.09);tail.rotation.z=side*.04}}
 box(metal,0,.925,.137,.075,.035,.018);add(new THREE.CylinderGeometry(.055,.06,.1,12),skin,0,1.55,0);
 ell(skin,0,1.73,0,faceWidth,.166,.112);ell(skin,0,1.64,.025,faceWidth*.78,.085,.079);
 for(const side of [-1,1]){ell(skin,side*.119,1.715,0,.024,.045,.023);ell(white,side*.045,1.742,.103,.024,.008,.005);ell(dark,side*.045,1.742,.109,.009,.008,.003);const brow=box(hair,side*.046,1.769,.106,.045,.008,.006);brow.rotation.z=side*-.08;ell(skin,side*.069,1.702,.078,.034,.025,.024)}
 ell(skin,0,1.709,.112,.017,.033,.023);ell(lip,0,1.671,.104,.031,.006,.004);box(dark,0,1.673,.108,.036,.002,.002);
 ell(hair,0,1.82,-.018,.129,.098,.116);ell(hair,-.105,1.752,-.01,.027,.072,.092);ell(hair,.105,1.752,-.01,.027,.072,.092);
 // Separate fringe locks and partings follow the five silhouettes in the poster.
 const locks=index===0?5:index===1||index===3?8:11;
 for(let j=0;j<locks;j++){const u=j/(locks-1),x=(u-.5)*.22,parted=index===1||index===3,drop=parted?Math.abs(u-.5)*.055:index===0?.01:.055;const strand=ell(hair,x,1.81-drop,.073,.021,index===0?.05:.069,.039);strand.rotation.z=index===0?-.45:(u<.5?-.2:.2)}
 const arms=[];for(const side of [-1,1]){const arm=new THREE.Group();arm.userData.arm=true;arm.position.set(side*.226,1.43,0);g.add(arm);add(new THREE.CylinderGeometry(.07,.056,.34,10),coat,side*.02,-.16,0,1,1,1,arm);const fore=add(new THREE.CylinderGeometry(.055,.04,.29,10),coat,side*.025,-.46,.03,1,1,1,arm);fore.rotation.x=-.14;ell(skin,side*.025,-.635,.06,.043,.064,.031,arm);for(let k=0;k<3;k++)box(coat,side*.028,-.36+k*.027,.055,.11,.009,.02,arm);arms.push(arm);if(side===1){add(new THREE.CylinderGeometry(.018,.018,.16,10),dark,side*.025,-.63,.125,1,1,1,arm).rotation.x=Math.PI/2;ell(metal,side*.025,-.63,.215,.028,.028,.03,arm)}}
 const coatOf=new THREE.MeshLambertMaterial({vertexColors:true});
 for(const parent of [g,...arms]){const pieces=parent.children.filter(item=>item.isMesh),shape=merged(THREE,pieces.map(item=>{item.updateMatrix();return{geometry:item.geometry,color:item.material.color,matrix:item.matrix}}));parent.remove(...pieces);parent.add(new THREE.Mesh(shape,coatOf))}
 g.scale.set(1,height,1);g.userData.illustrative=true;return g;
}
