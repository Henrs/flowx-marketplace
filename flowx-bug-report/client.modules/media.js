// 编辑只作用于离屏副本，直到用户保存才替换记录中的媒体引用。
export async function annotate(dialog,url,save) {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  if (!ctx || image.naturalHeight * image.naturalWidth > 20000000) throw new Error('图片过大或无法编辑')
  const tools = document.createElement('div')
  tools.className = 'br-row'
  const mode = document.createElement('select')
  mode.setAttribute('aria-label','标注工具')
  for (const name of ['画框','箭头','文字','遮挡','裁剪']) mode.add(new Option(name,name))
  const text = document.createElement('input')
  text.placeholder = '标注文字'
  text.maxLength = 80
  text.hidden = true
  mode.onchange = () => { text.hidden = mode.value !== '文字' }
  const message = document.createElement('small')
  message.textContent = '在图上拖动标注。遮挡使用不透明色块，保存后无法在这里撤销。'
  tools.append(mode,text)
  const commands = []
  const style = getComputedStyle(dialog)
  const accent = style.getPropertyValue('--fx-red').trim() || style.color
  const mask = style.color
  let drag
  function draw(command) {
    const {x,y,endX,endY,kind,caption} = command
    const dx = endX-x, dy = endY-y
    const left = Math.min(x,endX), top = Math.min(y,endY)
    const w = Math.abs(dx), h = Math.abs(dy)
    const unit = Math.max(2,canvas.width/300)
    ctx.lineWidth = unit
    ctx.strokeStyle = ctx.fillStyle = accent
    if (kind === '裁剪' && command !== drag) {
      const crop = ctx.getImageData(left,top,w,h)
      canvas.width = crop.width
      canvas.height = crop.height
      ctx.putImageData(crop,0,0)
    } else if (kind === '遮挡') {
      ctx.fillStyle = mask
      ctx.fillRect(left,top,w,h)
    } else if (kind === '箭头') {
      const angle = Math.atan2(dy,dx)
      ctx.beginPath()
      ctx.moveTo(x,y)
      ctx.lineTo(endX,endY)
      for (const a of [angle-0.55,angle+0.55]) {
        ctx.moveTo(endX,endY)
        ctx.lineTo(endX-6*unit*Math.cos(a),endY-6*unit*Math.sin(a))
      }
      ctx.stroke()
    } else if (kind === '文字') {
      ctx.font = 'bold ' + Math.max(16,unit*8) + 'px ' + style.fontFamily
      ctx.textBaseline = 'top'
      ctx.fillText(caption,x,y)
    } else ctx.strokeRect(left,top,w,h)
  }
  function paint() {
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    ctx.drawImage(image,0,0)
    for (const command of commands) draw(command)
    if (drag) draw(drag)
  }
  function point(e) {
    const rect = canvas.getBoundingClientRect()
    return [Math.max(0,Math.min(canvas.width,Math.round((e.clientX-rect.left)*canvas.width/rect.width))),
      Math.max(0,Math.min(canvas.height,Math.round((e.clientY-rect.top)*canvas.height/rect.height)))]
  }
  canvas.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return
    const [x,y] = point(e)
    canvas.setPointerCapture(e.pointerId)
    drag = {x,y,endX:x,endY:y,kind:mode.value,caption:text.value.trim()}
  }
  canvas.onpointermove = e => {
    if (!drag || !e.isPrimary) return
    const [x,y] = point(e)
    drag.endX = x
    drag.endY = y
    paint()
  }
  canvas.onpointerup = e => {
    if (!drag || !e.isPrimary) return
    canvas.onpointermove(e)
    const {x,y,endX,endY,kind,caption} = drag
    if (kind === '文字' ? caption : kind === '箭头' || (x !== endX && y !== endY)) commands.push(drag)
    drag = undefined
    paint()
  }
  canvas.onpointercancel = () => { drag = undefined; paint() }
  function action(name,fn) {
    const button = document.createElement('button')
    button.textContent = name
    button.onclick = fn
    tools.append(button)
  }
  action('撤销',() => { commands.pop(); paint() })
  action('取消',() => dialog.close())
  action('保存标注',async () => {
    tools.inert = canvas.inert = true
    try {
      await save(canvas.toDataURL('image/png').split(',')[1])
      dialog.close()
    } catch (error) { message.textContent = error.message }
    finally { tools.inert = canvas.inert = false }
  })
  paint()
  dialog.replaceChildren(tools,message,canvas)
  dialog.showModal()
}

// 两幅图按相同宽度显示。叠加不压缩高度，避免掩盖不同纵横比。
export function compare(dialog,files) {
  if (files.length < 2) throw new Error('请先添加设计图和实际截图，或两张不同平台截图')
  const tools = document.createElement('div')
  tools.className = 'br-row'
  const view = document.createElement('div')
  view.className = 'br-compare'
  const images = [new Image(),new Image()]
  const selects = images.map((img,i) => {
    const select = document.createElement('select')
    select.setAttribute('aria-label',i ? '实际截图' : '参考图')
    files.forEach((f,n) => select.add(new Option(f.role || '截图 ' + (n+1),String(n))))
    select.selectedIndex = i
    select.onchange = () => {
      img.alt = select.selectedOptions[0].text
      img.src = files[select.selectedIndex].url
    }
    select.onchange()
    tools.append(select)
    view.append(img)
    return select
  })
  const range = document.createElement('input')
  range.type = 'range'
  range.setAttribute('aria-label','实际截图不透明度')
  range.value = '50'
  range.hidden = true
  range.oninput = () => { images[1].style.opacity = range.hidden ? '1' : String(Number(range.value)/100) }
  const toggle = document.createElement('button')
  toggle.textContent = '叠加'
  toggle.onclick = () => {
    range.hidden = !range.hidden
    toggle.textContent = range.hidden ? '叠加' : '并排'
    view.classList.toggle('br-overlay',!range.hidden)
    range.oninput()
  }
  const swap = document.createElement('button')
  swap.textContent = '交换'
  swap.onclick = () => {
    const [a,b] = selects
    const old = a.value
    a.value = b.value
    b.value = old
    a.onchange()
    b.onchange()
  }
  const close = document.createElement('button')
  close.textContent = '关闭'
  close.onclick = () => dialog.close()
  tools.append(swap,toggle,range,close)
  dialog.replaceChildren(tools,view)
  dialog.showModal()
}
