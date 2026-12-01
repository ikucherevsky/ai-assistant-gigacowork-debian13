const traces=new WeakMap();

export function recordTaskStage(task,stage,httpStatus){
  if(!task)return;
  const stages=traces.get(task)??[];
  if(stages.some(event=>event.stage===stage))return;
  const event={stage,at:Date.now()};
  if(Number.isInteger(httpStatus)&&httpStatus>=100&&httpStatus<=599)event.httpStatus=httpStatus;
  stages.push(event);
  traces.set(task,stages);
}

export const taskStages=task=>traces.get(task)??[];
