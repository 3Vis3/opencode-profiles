// Fixed JXA program. Profile IDs arrive in argv, never as script text.
export const menuScript = `
ObjC.import('AppKit')
ObjC.registerSubclass({
  name: 'OpenCodeProfilePanel', superclass: 'NSPanel',
  methods: {canBecomeKeyWindow: {types: ['bool', []], implementation: function () { return true }}}
})
var choice = -1
ObjC.registerSubclass({
  name: 'ProfileMenuHandler',
  methods: {
    'selectProfile:': {
      types: ['void', ['id']],
      implementation: function (item) { choice = Number(item.tag) }
    }
  }
})
function standardMenu(app, selected, args, point) {
  var handler = $.ProfileMenuHandler.alloc.init
  var menu = $.NSMenu.alloc.initWithTitle('OpenCode')
  menu.autoenablesItems = false
  args.forEach(function(id, index) {
    var name = id.charAt(0).toUpperCase() + id.slice(1)
    var item = menu.addItemWithTitleActionKeyEquivalent(name, 'selectProfile:', '')
    item.target = handler
    item.tag = index
    item.state = id === selected ? 1 : 0
  })
  app.activateIgnoringOtherApps(true)
  // JXA converts JS null to NSNull. AppKit requires nil for screen coordinates.
  menu.popUpMenuPositioningItemAtLocationInView($(), point, $())
  return String(choice)
}

function screenAt(point) {
  var screens = $.NSScreen.screens
  for (var i = 0; i < screens.count; i++) {
    var screen = screens.objectAtIndex(i)
    if ($.NSPointInRect(point, screen.frame)) return screen
  }
  return $.NSScreen.mainScreen
}

function gray(value) {
  return $.NSColor.colorWithSRGBRedGreenBlueAlpha(value/255, value/255, value/255, 1)
}
function box(parent, x, y, width, height, radius, color) {
  var view = $.NSBox.alloc.initWithFrame($.NSMakeRect(x,y,width,height))
  view.boxType = $.NSBoxCustom
  view.titlePosition = $.NSNoTitle
  view.contentViewMargins = $.NSMakeSize(0,0)
  view.borderWidth = 0
  view.cornerRadius = radius
  view.fillColor = color
  parent.addSubview(view)
  return view
}
function label(parent, text, x, y, width, size, color, medium) {
  var field = $.NSTextField.labelWithString(text)
  field.font = $.NSFont.systemFontOfSizeWeight(size, medium ? 0.23 : 0)
  field.textColor = color
  field.lineBreakMode = $.NSLineBreakByTruncatingMiddle
  field.frame = $.NSMakeRect(x,y,width,18)
  parent.addSubview(field)
  return field
}
function icon(parent, symbol, x, color) {
  var image = $.NSImage.imageWithSystemSymbolNameAccessibilityDescription(symbol, $())
  var view = $.NSImageView.alloc.initWithFrame($.NSMakeRect(x,6,15,15))
  view.image = image
  view.contentTintColor = color
  parent.addSubview(view)
}

function profileMenu(app, selected, ids, point) {
  var dark = /Dark/.test(ObjC.unwrap(app.effectiveAppearance.name))
  var background = gray(dark ? 23 : 255)
  var border = gray(dark ? 45 : 229)
  var foreground = gray(dark ? 240 : 23)
  var muted = gray(dark ? 172 : 105)
  var hover = gray(dark ? 55 : 235)
  var frame = screenAt(point).visibleFrame
  var rowHeight = 26, top = 35, pad = 6
  var count = Math.min(ids.length, 10, Math.max(1, Math.floor((frame.size.height - 70)/rowHeight)))
  var width = Math.min(370, Math.max(220, 80 + 7 * Math.max.apply(null,ids.map(function(id){return id.length}))))
  var height = top + count * rowHeight + pad
  var x = Math.max(frame.origin.x+6,Math.min(point.x-65,frame.origin.x+frame.size.width-width-6))
  var y = point.y+17
  if (y+height > frame.origin.y+frame.size.height-6) y = Math.max(frame.origin.y+6,point.y-height-17)
  var panel = $.OpenCodeProfilePanel.alloc.initWithContentRectStyleMaskBackingDefer(
    $.NSMakeRect(Math.round(x),Math.round(y),width,height), $.NSWindowStyleMaskNonactivatingPanel, $.NSBackingStoreBuffered, false)
  panel.opaque = false
  panel.backgroundColor = $.NSColor.clearColor
  panel.hasShadow = true
  panel.level = $.NSFloatingWindowLevel
  panel.acceptsMouseMovedEvents = true
  panel.hidesOnDeactivate = false
  panel.becomesKeyOnlyIfNeeded = false
  var root = box(panel.contentView,0,0,width,height,12,background)
  root.borderWidth = 1
  root.borderColor = border
  label(root,ids.indexOf('Orca default') >= 0 ? 'This chat' : 'New chat',14,height-25,width-70,12,muted,true)
  var position = label(root,'',width-63,height-25,48,11,muted,false)
  position.alignment = $.NSTextAlignmentRight
  box(root,7,height-31,width-14,1,0,border)
  var symbols = {'Orca default':'arrow.uturn.backward',assistant:'bubble.left',orchestrator:'point.3.connected.trianglepath.dotted',
    build:'hammer',plan:'list.bullet.clipboard',review:'checkmark.rectangle'}
  var current = ids.indexOf(selected)
  var focus = Math.max(0,current)
  var first = Math.max(0, Math.min(focus-4,ids.length-count))
  var rows = []
  function renderRows() {
    rows.forEach(function(row){row.removeFromSuperview})
    rows = []
    position.stringValue = ids.length > count ? (first+1)+'–'+(first+count)+'/'+ids.length : ''
    for (var n=0; n<count; n++) {
      var index = first+n, id = ids[index]
      var row = box(root,pad,height-top-(n+1)*rowHeight,width-2*pad,rowHeight,6,index===focus ? hover : background)
      var name = id.charAt(0).toUpperCase()+id.slice(1)
      icon(row,Object.prototype.hasOwnProperty.call(symbols,id) ? symbols[id] : 'person',10,muted)
      label(row,name,31,4,width-77,13,foreground,false)
      if (index === current) icon(row,'checkmark',width-46,foreground)
      rows.push(row)
    }
  }
  function highlight(index) {
    if (focus === index) return
    focus = index
    if (index >= 0 && (index < first || index >= first+count)) {
      first = index < first ? index : index-count+1
      renderRows()
    } else rows.forEach(function(row,n){ row.fillColor = first+n===focus ? hover : background })
  }
  function hit(p) {
    var n = Math.floor((height-top-p.y)/rowHeight)
    return p.x >= pad && p.x < width-pad && n >= 0 && n < count ? first+n : -1
  }
  function key(code, text) {
    if (code === 53) return -1
    if (code === 36 || code === 76 || code === 49) return focus
    if (code === 125 || code === 48) highlight((focus+1)%ids.length)
    else if (code === 126) highlight(focus <= 0 ? ids.length-1 : focus-1)
    else if (code === 115) highlight(0)
    else if (code === 119) highlight(ids.length-1)
    else if (/^[a-z0-9]$/i.test(text)) {
      for (var i=1;i<=ids.length;i++) {
        var k = (focus+i)%ids.length
        if (ids[k].charAt(0).toLowerCase() === text.toLowerCase()) { highlight(k); break }
      }
    }
  }
  renderRows()
  panel.makeKeyAndOrderFront($())
  panel.orderFrontRegardless
  panel.makeKeyWindow
  panel.display
  var deadline = Date.now()+26000, wasKey = false, pressed = -1
  try {
    while (Date.now() < deadline) {
      // NSEventMaskAny loses its low bits when bridged through a JS number.
      var event = app.nextEventMatchingMaskUntilDateInModeDequeue(
        0x7fffffff, $.NSDate.dateWithTimeIntervalSinceNow(0.05), $.NSDefaultRunLoopMode, true)
      if (wasKey && (!panel.isKeyWindow || !panel.isVisible)) break
      if (panel.isKeyWindow) wasKey = true
      // JXA exposes some unsigned AppKit values as strings, including "0".
      if (Number($.NSEvent.pressedMouseButtons) > 0 && !$.NSPointInRect($.NSEvent.mouseLocation,panel.frame)) break
      if (!event || event.isNil()) continue
      var type = Number(event.type)
      if (type === Number($.NSEventTypeKeyDown)) {
        var result = key(Number(event.keyCode),ObjC.unwrap(event.charactersIgnoringModifiers))
        if (result !== undefined) return result
      } else if (type === Number($.NSEventTypeMouseMoved) || type === Number($.NSEventTypeLeftMouseDragged)) {
        highlight(hit(event.locationInWindow))
      } else if (type === Number($.NSEventTypeLeftMouseDown)) {
        pressed = hit(event.locationInWindow)
        highlight(pressed)
      } else if (type === Number($.NSEventTypeLeftMouseUp)) {
        if (pressed >= 0 && hit(event.locationInWindow) === pressed) return pressed
        pressed = -1
      } else if (type === Number($.NSEventTypeScrollWheel) && count < ids.length) {
        first = Math.max(0, Math.min(ids.length-count,first-Math.sign(event.scrollingDeltaY)))
        focus = hit(event.locationInWindow)
        renderRows()
      } else app.sendEvent(event)
      app.updateWindows
    }
    return -1
  } finally { panel.orderOut($()) }
}
function run(args) {
  var app = $.NSApplication.sharedApplication
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory)
  var selected = args.shift(), point = $.NSEvent.mouseLocation
  if ($.NSWorkspace.sharedWorkspace.isVoiceOverEnabled) return standardMenu(app,selected,args,point)
  try { return String(profileMenu(app,selected,args,point)) }
  catch (error) {
    console.log('Could not display the styled picker: '+String(error))
    return standardMenu(app,selected,args,point)
  }
}
`
