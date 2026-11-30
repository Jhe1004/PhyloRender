/* Explicit support-unit evidence; trees are read-only and inputs are explicit. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PhyloRenderSupportScale=api;})(globalThis,function(){
  'use strict';
  const empty=()=>({percentage:false,probability:false,unitValue:false,count:0,min:null,max:null,samples:[]});
  const merge=(left,right)=>{
    const mins=[left.min,right.min].filter(Number.isFinite),maxs=[left.max,right.max].filter(Number.isFinite);
    const samples=[];
    for(const item of [...(left.samples||[]),...(right.samples||[])]) if(!samples.includes(item)&&samples.length<5) samples.push(item);
    return {
      percentage:Boolean(left.percentage||right.percentage),
      probability:Boolean(left.probability||right.probability),
      unitValue:Boolean(left.unitValue||right.unitValue),
      count:(left.count||0)+(right.count||0),
      min:mins.length?Math.min(...mins):null,
      max:maxs.length?Math.max(...maxs):null,
      samples,
    };
  };
  function observe(evidence,raw){
    const text=String(raw??'').trim(),value=Number(text);
    if(!text||!Number.isFinite(value))return;
    if(value<0||value>100)throw Object.assign(new Error('Branch support value falls outside the valid [0, 100] range'),{code:'SUPPORT_VALUE_INVALID'});
    evidence.percentage||=value>1;evidence.probability||=value>0&&value<1;evidence.unitValue||=value===1;
    evidence.count=(evidence.count||0)+1;
    evidence.min=evidence.min===null?value:Math.min(evidence.min,value);
    evidence.max=evidence.max===null?value:Math.max(evidence.max,value);
    if(!evidence.samples)evidence.samples=[];
    if(!evidence.samples.includes(text)&&evidence.samples.length<5)evidence.samples.push(text);
  }
  function fromValues(values){const evidence=empty();for(const value of values)observe(evidence,value);return evidence;}
  function collect(tree,{field='last',getSupport=node=>node.support??node.label}={}){
    const evidence=empty();
    function visit(node,isRoot){
      if(!node.children?.length)return;
      // The root has no incoming branch and its support is not evidence.
      if(!isRoot){
        const parts=String(getSupport(node)??'').trim().split('/');
        observe(evidence,parts[field==='first'?0:parts.length-1]);
      }
      node.children.forEach(child=>visit(child,false));
    }
    visit(tree,true);return evidence;
  }
  function describe(evidence){
    const count=evidence?.count||0,min=evidence?.min??null,max=evidence?.max??null,sample_values=[...(evidence?.samples||[])];
    if(!count) return {count:0,min:null,max:null,sample_values:[],inferred_scale:'none',requires_explicit_scale:false,recommended_scale:null,guidance:'No numeric support values observed on internal branches.'};
    if(evidence.percentage&&evidence.probability) return {count,min,max,sample_values,inferred_scale:'mixed',requires_explicit_scale:true,recommended_scale:null,guidance:`Observed values span both (0, 1) and >1 (${min}–${max}); verify column split or specify probability/percent explicitly.`};
    if(evidence.percentage) return {count,min,max,sample_values,inferred_scale:'percent',requires_explicit_scale:false,recommended_scale:'percent',guidance:`Observed values in [${min}, ${max}] (>1 present) clearly indicate percentage (0–100).`};
    if(evidence.probability||evidence.unitValue) return {count,min,max,sample_values,inferred_scale:'ambiguous_0_to_1',requires_explicit_scale:true,recommended_scale:'probability',guidance:`Observed values confined to [0, 1] (${min}–${max}); most likely probability (0–1), though auto-detection requires explicit confirmation ("probability" or "percent").`};
    return {count,min,max,sample_values,inferred_scale:'zero_only',requires_explicit_scale:false,recommended_scale:'probability',guidance:'Only 0 values observed; equivalent in probability (0–1) and percentage (0–100).'};
  }
  function resolve(evidence,declared='auto'){
    if(!['auto','probability','percent'].includes(declared))throw Object.assign(new Error('Unknown branch support scale'),{code:'SUPPORT_SCALE_INVALID'});
    if(declared!=='auto')return declared;
    if(evidence.probability||evidence.unitValue&&!evidence.percentage){
      const range=Number.isFinite(evidence.min)?` Observed ${evidence.count||0} value(s) in [${evidence.min}, ${evidence.max}]${evidence.samples?.length?` (e.g. ${evidence.samples.join(', ')})`:''}.`:'';
      const remediation='Explicitly specify "probability" (0–1) or "percent" (0–100): options.support.scale (phylogeny), options.conflict.primary_support_scale / secondary_support_scale (conflict), support_trees[].scale (auxiliary trees), or options.cloud.phyparts_scale (cloud).';
      throw Object.assign(new Error(`Ambiguous or mixed branch support scale: values in [0, 1] may represent probabilities or low percentages; please explicitly select probability (0–1) or percentage (0–100).${range} ${remediation}`),{code:'SUPPORT_SCALE_AMBIGUOUS',remediation});
    }
    return evidence.percentage?'percent':'probability';
  }
  function decimal(value){
    // The safe statistics dialect has no exponent token. Expand the shortest
    // round-trip decimal instead of rounding a value near a support cutoff.
    return String(value).replace(/^(\d)(?:\.(\d+))?e-(\d+)$/,
      (_match,integer,fraction='',exponent)=>'0.'+'0'.repeat(Number(exponent)-1)+integer+fraction);
  }
  return Object.freeze({policy:'support-units-v3-explicit-ambiguous',empty,merge,fromValues,collect,describe,resolve,decimal});
});
