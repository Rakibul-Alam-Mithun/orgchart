/* ==========================================================================
   CHART-SPECIFIC LOGIC (chart.js)
   ========================================================================== */

// roots, positions, and buildTree are defined globally in app.js

/* ---------------- Layout with variable widths & personal staff rows ---------------- */
const NODE_W_MIN = 180, NODE_H=86, H_GAP=48, V_GAP=30, TOP_MARGIN=120;
const RIGHT_ELBOW_OFFSET =1; // offset from node right edge to the staff-right elbow/toggle
const STAFF_V_GAP = 14;
const STAFF_X_OFFSET = 40; // must match placement
const STAFF_CHILD_X_GAP = 50; // must match placement
// Controls how far down (as a ratio) the bus line is placed when there are no visible staff under a manager.
// 0.5 = midpoint (original); higher means a longer vertical line before the horizontal bus.
const NO_STAFF_BUS_RATIO = 0.6;
// Extra vertical drop applied to place children lower when a manager has staff but they are hidden
// This pushes the horizontal bus and all children down a bit without affecting other layouts
const NO_STAFF_CHILD_EXTRA = 12;

function measureTextWidth(text, fontSize=14, fontFamily='Inter, Arial'){
  const svgEl = document.getElementById('stage');
  if (!svgEl) return 0;
  const t = document.createElementNS('http://www.w3.org/2000/svg','text');
  t.setAttribute('x', -9999); t.setAttribute('y', -9999);
  t.setAttribute('font-size', fontSize); t.setAttribute('font-family', fontFamily);
  t.textContent = text || '';
  svgEl.appendChild(t);
  const w = t.getComputedTextLength();
  t.remove();
  return w;
}

// New function to measure text width for HTML elements (like table cells)
function measureTextWidthForTable(text, font = '1em Inter, system-ui, Segoe UI, Roboto, Arial') {
  const span = document.createElement('span');
  span.style.visibility = 'hidden';
  span.style.position = 'absolute';
  span.style.whiteSpace = 'nowrap';
  span.style.font = font;
  span.textContent = text;
  document.body.appendChild(span);
  const width = span.offsetWidth;
  span.remove();
  return width;
}

function hasBottomPlusButton(node) {
  if (!node) return false;
  const isStaff = node.RelationType && (node.RelationType === 'personal' || node.RelationType === 'personalstaff' || node.RelationType === 'staff');
  if (isStaff) return false;
  if (node._children && node._children.length > 0) return false;
  if (!node.ManagerID) {
    const siblings = (typeof data !== 'undefined' ? data : []).filter(d => !d.ManagerID && (!d._children || d._children.length === 0));
    return siblings.length === 1;
  }
  const parent = (typeof nodesById !== 'undefined') ? nodesById.get(node.ManagerID) : null;
  if (parent && parent._children && parent._children.length > 0) {
    const lastChild = parent._children[parent._children.length - 1];
    return lastChild.ID === node.ID;
  }
  return false;
}

function findCommanderWithStaffBlock(node) {
  let curr = node;
  while (curr) {
    const isStaff = curr.RelationType && (curr.RelationType === 'personal' || curr.RelationType === 'personalstaff' || curr.RelationType === 'staff');
    if (isStaff && curr.ManagerID && typeof nodesById !== 'undefined') {
      return nodesById.get(curr.ManagerID) || null;
    }
    curr = (curr.ManagerID && typeof nodesById !== 'undefined') ? nodesById.get(curr.ManagerID) : null;
  }
  return null;
}

function shiftCommanderMainChildren(cmdNode, nodeDisplacements, shiftY) {
  if (!cmdNode) return;
  (cmdNode._children || []).forEach(ch => {
    if (typeof positions !== 'undefined' && positions.has(ch) && (typeof draggingNode === 'undefined' || !draggingNode || ch.ID !== draggingNode.ID)) {
      collectSubtreeNodes(ch).forEach(n => {
        if (!nodeDisplacements.has(n)) {
          nodeDisplacements.set(n, { dx: 0, dy: shiftY });
        }
      });
    }
  });
}

function ensureNodeWidths(){
  data.forEach(n=>{
    const nameLine = ((n.Rank? n.Rank + ' ' : '') + (n.Name || ''));
    const nameW = measureTextWidth(nameLine, 14);
    const apptW = measureTextWidth(n.Appt || n.Position || '', 12);
    const deptW = measureTextWidth(n.Arms || '', 11);
    const staffMax = n._staff && n._staff.length ? Math.max(...n._staff.map(s => {
      const sNameLine = ((s.Rank? s.Rank+' ':'') + (s.Name||''));
      return measureTextWidth(sNameLine, 12);
    })) : 0;
    const maxText = Math.max(nameW, apptW, deptW, staffMax);
    const padding = 125;
    let w = Math.max(NODE_W_MIN, Math.ceil(maxText + padding));
    if (w % 2 !== 0) w += 1;
    n._w = w;
  });
}

function hasOnlyLeafChildren(node) {
  return node._children.length > 0 && node._children.every(ch => ch._children.length === 0);
}

function assignDepths(n, depth){ n._depth = depth; if(!n._collapsed) n._children.forEach(c=>assignDepths(c, depth+1)); }

function computePositions() {
    positions.clear();
    ensureNodeWidths();

    const isAllowed = (n) => (
        VISIBLE_NODE_SET === null || (n && VISIBLE_NODE_SET.has(n.ID))
    );

    const getVisibleChildren = (n) => (
        (n._children || []).filter(ch => isAllowed(ch))
    );

    const getVisibleStaff = (n) => (
        (n._staff || []).filter(st => isAllowed(st))
    );

    function subtreeWidth(node){
      if (!isAllowed(node)) return 0;
      const visibleChildren = getVisibleChildren(node);
      const rightPad = (node && node._subordinateCount > 0) ? (36 + Math.max(0, String((node._subordinateCount+1)).length - 2) * 8) : 0;
      let baseWidth;
      if ((node._collapsed || visibleChildren.length === 0)) {
        baseWidth = (node._w || NODE_W_MIN) + H_GAP + rightPad;
      } else if (visibleChildren.length > 0 && visibleChildren.every(ch => (getVisibleChildren(ch).length === 0))) {
        // All visible children are leaves stacked vertically: width is max(parent, widest child)
        const parentW = (node._w || NODE_W_MIN) + H_GAP + rightPad;
        const widestChildW = Math.max(...visibleChildren.map(ch => {
          const chPad = (ch && ch._subordinateCount > 0) ? (36 + Math.max(0, String((ch._subordinateCount+1)).length - 2) * 8) : 0;
          return (ch._w || NODE_W_MIN) + H_GAP + chPad;
        }));
        baseWidth = Math.max(parentW, widestChildW);
      } else {
        // Children include non-leaves, laid out horizontally: sum widths
        baseWidth = visibleChildren.reduce((s,ch)=> s + subtreeWidth(ch), 0);
      }

      // Include extra width for staff-undercommand right-side expansion (only when staff are visible)
      if (node && node._staffVisible) {
        const visibleStaff = getVisibleStaff(node);
        let maxRightExtent = 0;
        const parentW = (node._w || NODE_W_MIN);
        visibleStaff.forEach(st => {
          if (!st || !st._staffChildrenExpanded) return;
          const stChildren = getVisibleChildren(st);
          if (!stChildren || stChildren.length === 0) return;
          const onlyLeafSR = stChildren.every(ch => getVisibleChildren(ch).length === 0);
          let widthRight = 0;
          if (onlyLeafSR) {
            // vertical stack: reserve the widest child
            widthRight = Math.max(...stChildren.map(ch => subtreeWidth(ch)));
          } else {
            // horizontal row: reserve total width of row
            widthRight = stChildren.reduce((s, ch) => s + subtreeWidth(ch), 0);
          }
          // Reserve additional width for staff-of-staff list if visible
          let sosWidth = 0;
          if (Array.isArray(st._staff) && st._staff.length > 0 && st._staffOfStaffVisible) {
            const visibleSOS = st._staff.filter(sx => isAllowed(sx));
            if (visibleSOS.length > 0) {
              const widestSOS = Math.max(...visibleSOS.map(sx => (sx._w || NODE_W_MIN) + H_GAP));
              // vertical list to the right of the bus: small gap of 20px
              sosWidth = 20 + widestSOS;
            }
          }
          // Total right boundary reached from managerCenterX:
          // staff sits at managerCenterX + STAFF_X_OFFSET.
          // children block starts at staff.x + staff._w + STAFF_CHILD_X_GAP.
          // children block extends by widthRight + sosWidth.
          const extentFromCenter = STAFF_X_OFFSET + (st._w || NODE_W_MIN) + STAFF_CHILD_X_GAP + widthRight + sosWidth;
          maxRightExtent = Math.max(maxRightExtent, extentFromCenter);
        });
        if (maxRightExtent > 0) {
          // Manager center sits at (coreWidth - H_GAP)/2 from subtree's left.
          // Required total width to fit manager core on left and staff expansion on right with safety gap:
          const coreW = subtreeCoreWidth(node);
          const reqWidth = (coreW / 2) + maxRightExtent + H_GAP;
          baseWidth = Math.max(baseWidth, reqWidth);
        }
      }

      return baseWidth;
    }

    // Core width used for centering the parent node without including any extra right reservation for staff-right expansions.
    function subtreeCoreWidth(node){
      if (!isAllowed(node)) return 0;
      const visibleChildren = getVisibleChildren(node);
      const rightPad = (node && node._subordinateCount > 0) ? (36 + Math.max(0, String((node._subordinateCount+1)).length - 2) * 8) : 0;
      if ((node._collapsed || visibleChildren.length === 0)) return (node._w || NODE_W_MIN) + H_GAP + rightPad;
      if (visibleChildren.length > 0 && visibleChildren.every(ch => (getVisibleChildren(ch).length === 0))) {
        const parentW = (node._w || NODE_W_MIN) + H_GAP + rightPad;
        const widestChildW = Math.max(...visibleChildren.map(ch => {
          const chPad = (ch && ch._subordinateCount > 0) ? (36 + Math.max(0, String((ch._subordinateCount+1)).length - 2) * 8) : 0;
          return (ch._w || NODE_W_MIN) + H_GAP + chPad;
        }));
        return Math.max(parentW, widestChildW);
      }
      return visibleChildren.reduce((s,ch)=> s + subtreeCoreWidth(ch), 0);
    }

    // Helper: compute placed subtree bottom using current positions
    function getPlacedSubtreeBottom(n){
        let maxB = -Infinity;
        const visit = (x)=>{
            if (!x) return;
            const p = positions.get(x);
            if (p) {
                const extra = hasBottomPlusButton(x) ? 50 : 0;
                maxB = Math.max(maxB, p.y + NODE_H + extra);
            }
            // traverse both children and staff
            (x._children||[]).forEach(visit);
            (x._staff||[]).forEach(visit);
        };
        visit(n);
        if (maxB !== -Infinity) return maxB;
        const selfPos = positions.get(n);
        return selfPos ? (selfPos.y + NODE_H + (hasBottomPlusButton(n) ? 50 : 0)) : 0;
    }

    function place(node, xStart, yStart) {
        if (!isAllowed(node)) return;
        // X position calculation
        const width = subtreeWidth(node);
        const coreWidth = subtreeCoreWidth(node);
        const nodeX = !node.ManagerID && node._manualX != null
            ? node._manualX
            : xStart + (coreWidth - (node._w + H_GAP)) / 2; // center on core width so the parent spine doesn't shift

        positions.set(node, { x: Math.round(nodeX), y: yStart });

        // --- Staff Placement ---
        let staffBlockHeight = 0;
        let staffExpansionMaxBottomY = yStart + NODE_H; // track bottom of any expanded staff-right subtree
        const visibleStaff = getVisibleStaff(node);
        if (visibleStaff.length > 0 && node._staffVisible) { // Only account for staff if visible
            const STAFF_X_OFFSET = 40; // Gap from the main connector line
            const managerCenterX = nodeX + (node._w || NODE_W_MIN) / 2;
            let staffY = yStart + NODE_H + STAFF_V_GAP;
            visibleStaff.forEach(st => {
                const staffX = managerCenterX + STAFF_X_OFFSET;
                positions.set(st, { x: Math.round(staffX), y: staffY });
                // track baseline bottom across staff rows
                staffExpansionMaxBottomY = Math.max(staffExpansionMaxBottomY, staffY + NODE_H);
                staffY += NODE_H + STAFF_V_GAP;
            });
            staffBlockHeight = (visibleStaff.length * (NODE_H + STAFF_V_GAP));

            // If a staff member has undercommands and is expanded, place their undercommands to the right side
            const STAFF_CHILD_X_GAP = 50; // horizontal gap from staff right edge to their undercommands block
            visibleStaff.forEach(st => {
                if (!st || !st._staffChildrenExpanded) return;
                const staffPos = positions.get(st);
                if (!staffPos) return;
                const staffChildren = getVisibleChildren(st);
                if (!staffChildren || staffChildren.length === 0) return;
                const baseX = staffPos.x + (st._w || NODE_W_MIN) + STAFF_CHILD_X_GAP;
                const onlyLeafSR = staffChildren.every(ch => getVisibleChildren(ch).length === 0);
                const staffMidY = staffPos.y + NODE_H / 2;
                const CHILD_OFFSET_BELOW_BUS = Math.max(60, V_GAP / 2);
                const startYBelowBus = staffMidY + CHILD_OFFSET_BELOW_BUS;

                // 1) Provisional placement of children at startYBelowBus to compute bus center
                let provBottom = startYBelowBus;
                if (onlyLeafSR) {
                    let cy = startYBelowBus;
                    const maxChildW = Math.max(...staffChildren.map(ch => ch._w || NODE_W_MIN));
                    const colCenterX = Math.round(baseX + maxChildW / 2);
                    staffChildren.forEach(ch => {
                        const childW = ch._w || NODE_W_MIN;
                        const childX = Math.round(colCenterX - childW / 2);
                        positions.set(ch, { x: childX, y: cy });
                        const extra = hasBottomPlusButton(ch) ? 50 : 0;
                        const btm = cy + NODE_H + extra;
                        provBottom = Math.max(provBottom, btm);
                        cy = cy + NODE_H + V_GAP;
                    });
                } else {
                    const rowWidth = staffChildren.reduce((sum, ch) => sum + subtreeWidth(ch), 0);
                    let cx = baseX;
                    const cy = startYBelowBus;
                    staffChildren.forEach(ch => {
                        place(ch, cx, cy);
                        const btm = getPlacedSubtreeBottom(ch);
                        provBottom = Math.max(provBottom, btm);
                        cx += subtreeWidth(ch);
                    });
                }

                // 2) Compute bus center from actual placed children positions
                const centersPlaced = staffChildren.map(ch => {
                    const p = positions.get(ch);
                    return p ? (p.x + (ch._w || NODE_W_MIN) / 2) : baseX;
                });
                const minC = Math.min(...centersPlaced);
                const maxC = Math.max(...centersPlaced);
                const busCenterX = (minC + maxC) / 2;

                // 3) Place staff-of-staff list immediately to the right of the bus and below the toggle
                let listBottom = startYBelowBus;
                if (Array.isArray(st._staff) && st._staff.length > 0 && st._staffOfStaffVisible) {
                    const visibleSOS = st._staff.filter(sx => isAllowed(sx));
                    if (visibleSOS.length > 0) {
                        const listLeftX = busCenterX + 20;
                        const TOGGLE_OFFSET_Y = 30;
                        const TOGGLE_MARGIN = 10;
                        let sosY = staffMidY + TOGGLE_OFFSET_Y + TOGGLE_MARGIN;
                        visibleSOS.forEach(sx => {
                            place(sx, listLeftX, sosY);
                            const btm = getPlacedSubtreeBottom(sx);
                            listBottom = Math.max(listBottom, btm);
                            sosY = btm + STAFF_V_GAP;
                        });
                    }
                }

                // 4) If list overlaps, re-place children lower
                let childrenStartY = startYBelowBus;
                if (listBottom > startYBelowBus) {
                    childrenStartY = listBottom + V_GAP;
                    if (onlyLeafSR) {
                        let cy = childrenStartY;
                        const maxChildW = Math.max(...staffChildren.map(ch => ch._w || NODE_W_MIN));
                        const colCenterX = Math.round(baseX + maxChildW / 2);
                        staffChildren.forEach(ch => {
                            const childW = ch._w || NODE_W_MIN;
                            const childX = Math.round(colCenterX - childW / 2);
                            positions.set(ch, { x: childX, y: cy });
                            cy += NODE_H + V_GAP;
                        });
                    } else {
                        let cx = baseX;
                        const cy = childrenStartY;
                        staffChildren.forEach(ch => {
                            place(ch, cx, cy);
                            const btm = getPlacedSubtreeBottom(ch);
                            cx += subtreeWidth(ch);
                        });
                    }
                }

                // Track final bottom across list and children
                staffChildren.forEach(ch => {
                    const btm = getPlacedSubtreeBottom(ch);
                    staffExpansionMaxBottomY = Math.max(staffExpansionMaxBottomY, btm);
                });
                staffExpansionMaxBottomY = Math.max(staffExpansionMaxBottomY, listBottom);
            });
        }

        // --- Children Placement ---
        const visibleChildren = getVisibleChildren(node);
        if (!node._collapsed && visibleChildren.length > 0) {
            // Add extra vertical space if staff are hidden and the button is present (consider visible staff only)
            const hasHiddenStaff = (visibleStaff.length > 0 && !node._staffVisible);
            const isBranchedOut = visibleChildren.length > 1 && !visibleChildren.every(ch => getVisibleChildren(ch).length === 0);

            let staffButtonOffset = 0;
            let noStaffChildExtra = 0;
            if (hasHiddenStaff) {
                if (isBranchedOut) {
                    staffButtonOffset = 30; // 30px extra space for button & horizontal bus bar
                    noStaffChildExtra = NO_STAFF_CHILD_EXTRA; // 12px
                } else {
                    staffButtonOffset = 16; // 16px extra space: keeps button clear while keeping straight vertical line compact
                    noStaffChildExtra = 0;
                }
            }

            let childrenY = yStart + NODE_H + staffBlockHeight + V_GAP + staffButtonOffset + noStaffChildExtra;
            // Ensure children block is pushed below any expanded staff-right subtree to avoid overlap
            childrenY = Math.max(childrenY, staffExpansionMaxBottomY + V_GAP);

            // Reserve horizontal space on the RIGHT for expanded staff-right subtree so children rows do not overlap it
            let reservedRight = 0;
            if (node._staffVisible) {
              const visibleStaffNow = getVisibleStaff(node);
              visibleStaffNow.forEach(st => {
                if (!st || !st._staffChildrenExpanded) return;
                const stChildren = getVisibleChildren(st);
                if (!stChildren || stChildren.length === 0) return;
                const onlyLeafSR = stChildren.every(ch => getVisibleChildren(ch).length === 0);
                let widthRight = 0;
                if (onlyLeafSR) {
                  widthRight = Math.max(...stChildren.map(ch => subtreeWidth(ch)));
                } else {
                  widthRight = stChildren.reduce((s, ch) => s + subtreeWidth(ch), 0);
                }
                // Include width for staff-of-staff list when visible
                let sosWidth = 0;
                if (Array.isArray(st._staff) && st._staff.length > 0 && st._staffOfStaffVisible) {
                  const visibleSOS = st._staff.filter(sx => isAllowed(sx));
                  if (visibleSOS.length > 0) {
                    const widestSOS = Math.max(...visibleSOS.map(sx => (sx._w || NODE_W_MIN) + H_GAP));
                    sosWidth = 20 + widestSOS; // 20px gap from bus
                  }
                }
                const extentFromCenter = STAFF_X_OFFSET + (st._w || NODE_W_MIN) + STAFF_CHILD_X_GAP + widthRight + sosWidth;
                reservedRight = Math.max(reservedRight, extentFromCenter);
              });
            }

            const onlyLeaf = visibleChildren.length > 0 && visibleChildren.every(ch => getVisibleChildren(ch).length === 0);
            if (onlyLeaf) {
                // Stack leaf children vertically
                let leafY = childrenY;
                visibleChildren.forEach(ch => {
                    // Center each child exactly under the manager's center to enable a straight vertical link
                    const nodeWidth = (node._w || NODE_W_MIN);
                    const managerCenterX = Math.round(nodeX + nodeWidth / 2);
                    const childW = (ch._w || NODE_W_MIN);
                    const childX = Math.round(managerCenterX - childW / 2);
                    positions.set(ch, { x: childX, y: leafY });
                    leafY += NODE_H + V_GAP;
                });
            } else if (visibleChildren.length === 1) {
                // Single child with descendants: center child's subtree core directly under the manager
                const nodeWidth = (node._w || NODE_W_MIN);
                const managerCenterX = Math.round(nodeX + nodeWidth / 2);
                const ch = visibleChildren[0];
                const chCoreWidth = subtreeCoreWidth(ch);
                const chXStart = Math.round(managerCenterX - (chCoreWidth - H_GAP) / 2);
                place(ch, chXStart, childrenY);
            } else {
                // Place children horizontally
                let cx = xStart; // start at left edge of this subtree block
                // shift to center children within the left available width (width - reservedRight)
                const rowWidth = visibleChildren.reduce((sum, ch) => sum + subtreeWidth(ch), 0);
                cx += Math.max(0, ((width - reservedRight) - rowWidth) / 2);
                visibleChildren.forEach(ch => {
                    place(ch, Math.round(cx), childrenY);
                    cx += subtreeWidth(ch);
                });
            }
        }
    }

    // --- Main layout execution ---
    roots.forEach(r => assignDepths(r, 0)); // Keep depth for other purposes

    // Determine visible roots: allowed nodes whose manager is not allowed or missing
    const visibleRoots = data.filter(n => isAllowed(n) && (!n.ManagerID || !nodesById.has(n.ManagerID) || !isAllowed(nodesById.get(n.ManagerID))));
    const total = visibleRoots.reduce((s, r) => s + subtreeWidth(r), 0);
    const startXBase = Math.max(200, 800 - total / 2);
    let cur = startXBase;
    visibleRoots.forEach(r => {
        place(r, cur, TOP_MARGIN);
        cur += subtreeWidth(r);
    });
}

/* ---------------- Rendering ---------------- */
const svg = document.getElementById('stage');
const gGrid = document.getElementById('grid');
const gLinks = document.getElementById('links');
const gNodes = document.getElementById('nodes');
const gDragLayer = document.getElementById('dragLayer');
const hud = document.getElementById('hud');

function calculateSubordinateCounts() {
    const counts = new Map();
    function count(node) {
        if (!node) return 0;
        if (counts.has(node.ID)) return counts.get(node.ID);
        let total = 0;
        // include all immediate children and recurse
        if (Array.isArray(node._children)) {
            node._children.forEach(child => { if (child) total += 1 + count(child); });
        }
        // include all personal staff and their full subtrees
        if (Array.isArray(node._staff)) {
            node._staff.forEach(st => { if (st) total += 1 + count(st); });
        }
        counts.set(node.ID, total);
        return total;
    }
    data.forEach(node => { node._subordinateCount = count(node); });
}

function calculateCommandTeamCounts() {
    // Step 1: compute a total for each manager: 1 (manager) + sum over staff (1 + staff's full descendants)
    data.forEach(mgr => {
        if (!Array.isArray(mgr._staff) || mgr._staff.length === 0) {
            mgr._commandTeamTotal = 0; // no personal staff => no command team count
            return;
        }
        let total = 1; // include the commander himself
        mgr._staff.forEach(st => {
            const desc = (typeof st._subordinateCount === 'number') ? st._subordinateCount : 0;
            total += 1 + desc; // the staff member + all beneath that staff
        });
        mgr._commandTeamTotal = total;
    });

    // Step 2: write that total onto each staff node for easy display (we only render on the first staff)
    data.forEach(node => {
        if (node.ManagerID && nodesById.has(node.ManagerID)) {
            const manager = nodesById.get(node.ManagerID);
            if (manager && Array.isArray(manager._staff) && manager._staff.some(s => s && s.ID === node.ID)) {
                node._commandTeamCount = manager._commandTeamTotal || 0;
            }
        }
    });
}

function layoutAndRender(){
  if (!svg) return; // Guard for pages without chart
  // Guard: for non-admin users, wait until auth/data-access step is done
  const isAdmin = (CURRENT_USER_ROLE && CURRENT_USER_ROLE.toLowerCase() === 'admin');
  if (!isAdmin && !AUTH_READY) {
    setTimeout(layoutAndRender, 100);
    return;
  }
  if (typeof calculatePostings === 'function') calculatePostings();
  calculateSubordinateCounts();
  calculateCommandTeamCounts();
  // Recompute visibility based on CURRENT_DATA_ACCESS before layout
  recomputeVisibility();
  computePositions(); renderLinks(); renderNodes();
  let hudText = '';
  if (window.NO_DATA_MESSAGE) {
    hudText = 'No Data to Show !';
  } else if (typeof searchBox !== 'undefined' && searchBox && searchBox.value.trim() && typeof searchResults !== 'undefined') {
    const visibleCount = (typeof filterByVisibility === 'function') ? filterByVisibility(searchResults).length : searchResults.length;
    hudText = `Results: ${visibleCount}`;
  }
  if (hud) hud.textContent = hudText;
  // Toggle HUD visibility based on content
  if (hudText && hud) { try { hud.style.display = 'block'; } catch(_){} } else if (hud) { try { hud.style.display = 'none'; } catch(_){} }

  // Final guard check to self-heal if nodes didn't attach due to timing
  try { RenderGuard.schedule(); } catch(_){}

  // Initial viewport centering: if exactly one visible root, center it to top-middle
  if (!INITIAL_CENTER_DONE) {
    const isAllowed = (n) => (VISIBLE_NODE_SET === null || (n && VISIBLE_NODE_SET.has(n.ID)));
    const visibleRoots = data.filter(n => isAllowed(n) && (!n.ManagerID || !nodesById.has(n.ManagerID) || !isAllowed(nodesById.get(n.ManagerID))));
    if (visibleRoots.length === 1) {
      const root = visibleRoots[0];
      const pos = positions.get(root);
      if (pos) {
        const vbW = 1600/scale, vbH = 900/scale;
        const centerX = pos.x + (root._w || NODE_W_MIN)/2;
        origin.x = Math.max(0, Math.round(centerX - vbW/2));
        // Keep root near top with a small margin without changing node layout
        origin.y = Math.max(0, Math.round(pos.y - 30));
        targetOrigin.x = origin.x;
        targetOrigin.y = origin.y;
        targetScale = scale;
        updateViewBox();
      }
    }
    INITIAL_CENTER_DONE = true;
  }
}

function isHiddenByCollapse(node){
  let cur=node;
  while(cur.ManagerID){
    const p = nodesById.get(cur.ManagerID);
    if(!p) break;
    if(p._collapsed) return true;
    cur = p;
  }
  return false;
}

function renderLinks() {
    gLinks.innerHTML = '';

    data.forEach(n => {
        const p1 = positions.get(n);
        if (!p1) return;

        const managerBottomY = p1.y + NODE_H;
        const managerCenterX = p1.x + (n._w || NODE_W_MIN) / 2;

        // Helper for this scope: get placed subtree bottom using existing positions
        const getPlacedBottom = (node) => {
            let maxB = -Infinity;
            const visit = (x)=>{
                if (!x) return;
                const p = positions.get(x);
                if (p) {
                    const extra = hasBottomPlusButton(x) ? 50 : 0;
                    maxB = Math.max(maxB, p.y + NODE_H + extra);
                }
                (x._children||[]).forEach(visit);
                (x._staff||[]).forEach(visit);
            };
            visit(node);
            return maxB === -Infinity ? managerBottomY : maxB;
        };

        // Right-side links for staff whose undercommands are expanded to the right
        const isStaffNode = n.RelationType && (n.RelationType === 'personal' || n.RelationType === 'personalstaff' || n.RelationType === 'staff');
        if (isStaffNode && n._staffChildrenExpanded) {
            const mgr = (n.ManagerID && nodesById.has(n.ManagerID)) ? nodesById.get(n.ManagerID) : null;
            const managerVisible = !!(mgr && positions.has(mgr));
            if (managerVisible && mgr._staffVisible) {
                const visibleChildren = (n._children || []).filter(ch => positions.has(ch) && !isHiddenByCollapse(ch));
                if (visibleChildren.length > 0) {
                    const staffRightX = p1.x + (n._w || NODE_W_MIN);
                    const staffMidY = p1.y + NODE_H / 2;
                    let d = '';
                    const xCenters = visibleChildren.map(ch => positions.get(ch).x + (ch._w || NODE_W_MIN) / 2);
                    const minX = Math.min(...xCenters);
                    const maxX = Math.max(...xCenters);
                    const centerX = Math.round((minX + maxX) / 2); // Center of all child centers
                    
                    const verticalDrop = 30;
                    const visibleSOS = (Array.isArray(n._staff) ? n._staff.filter(sx => positions.has(sx)) : []);
                    let sosBottomY = staffMidY + verticalDrop;
                    if (n._staffOfStaffVisible && visibleSOS.length > 0) {
                        const sosBottoms = visibleSOS.map(sx => {
                            const p = positions.get(sx);
                            return p ? (p.y + NODE_H) : (staffMidY + verticalDrop);
                        });
                        sosBottomY = Math.max(...sosBottoms);
                    }
                    const BUS_CHILD_GAP_RS = Math.max(20, V_GAP / 2);
                    const busChildrenY = Math.max(staffMidY + verticalDrop, (n._staffOfStaffVisible ? (sosBottomY + BUS_CHILD_GAP_RS) : (staffMidY + verticalDrop)));

                    const onlyLeafSR = visibleChildren.length > 0 && visibleChildren.every(ch => {
                        const chChildren = (ch._children || []).filter(grand => positions.has(grand) && !isHiddenByCollapse(grand));
                        return chChildren.length === 0;
                    });

                    if (onlyLeafSR) {
                        // Sibling leaf nodes stacked vertically in a single column to the right of the staff member.
                        // Draw clean, single vertical alignment without overlapping bus lines:
                        // 1. Single incoming line: staffRightX -> turn at column center -> straight down to Child 1 top.
                        // 2. Inter-node vertical segments: Child 1 bottom -> Child 2 top, Child 2 bottom -> Child 3 top.
                        const sortedChildren = [...visibleChildren].sort((a, b) => {
                            const yA = positions.get(a)?.y || 0;
                            const yB = positions.get(b)?.y || 0;
                            return yA - yB;
                        });

                        const colCenterX = Math.round(positions.get(sortedChildren[0]).x + (sortedChildren[0]._w || NODE_W_MIN) / 2);
                        const firstTop = positions.get(sortedChildren[0]).y;
                        d = `M ${staffRightX} ${staffMidY} L ${colCenterX} ${staffMidY} L ${colCenterX} ${firstTop}`;

                        let prevBottom = firstTop + NODE_H;
                        for (let i = 1; i < sortedChildren.length; i++) {
                            const ch = sortedChildren[i];
                            const chTop = positions.get(ch)?.y || 0;
                            if (chTop > prevBottom) {
                                d += ` M ${colCenterX} ${prevBottom} L ${colCenterX} ${chTop}`;
                            }
                            prevBottom = chTop + NODE_H;
                        }
                    } else {
                        // Multi-branch horizontal tree:
                        // 1. Horizontal stem to bus center
                        d += `M ${staffRightX} ${staffMidY} L ${centerX} ${staffMidY}`;
                        // 2. Vertical drop from staffMidY down to horizontal bus
                        d += ` M ${centerX} ${staffMidY} L ${centerX} ${busChildrenY}`;
                        // 3. Horizontal bus spanning across all child drops
                        d += ` M ${minX} ${busChildrenY} L ${maxX} ${busChildrenY}`;
                        // 4. Vertical drops from bus to each child
                        visibleChildren.forEach(ch => {
                            const p2 = positions.get(ch);
                            const childCenterX = Math.round(p2.x + (ch._w || NODE_W_MIN) / 2);
                            const childTop = p2.y;
                            d += ` M ${childCenterX} ${busChildrenY} L ${childCenterX} ${childTop}`;
                        });
                    }

                    if (d) {
                        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                        path.setAttribute('d', d.trim());
                        path.setAttribute('class', 'link');
                        path.setAttribute('data-mgr-id', n.ID);
                        gLinks.appendChild(path);
                    }
                }
                return;
            }
        }

        // Draw links to visible staff members
        const visibleStaff = (n._staff || []).filter(st => positions.has(st) && !isHiddenByCollapse(st));
        if (visibleStaff.length > 0 && n._staffVisible) {
            visibleStaff.forEach(st => {
                const sp = positions.get(st);
                if (!sp) return;
                const stMidY = Math.round(sp.y + NODE_H / 2);
                const staffLink = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                staffLink.setAttribute('d', `M ${managerCenterX} ${managerBottomY} L ${managerCenterX} ${stMidY} L ${sp.x} ${stMidY}`);
                staffLink.setAttribute('class', 'link');
                staffLink.setAttribute('data-mgr-id', n.ID);
                staffLink.setAttribute('data-child-id', st.ID);
                gLinks.appendChild(staffLink);
            });
        }

        // Draw links to Children
        if (n._children && n._children.length > 0 && !n._collapsed) {
            const visibleChildren = n._children.filter(ch => !isHiddenByCollapse(ch) && positions.has(ch));
            if (visibleChildren.length === 0) return;

if (visibleChildren.length === 1) {
                const ch = visibleChildren[0];
                const p2 = positions.get(ch);
                if (p2) {
                    const childCenterX = Math.round(p2.x + (ch._w || NODE_W_MIN) / 2);
                    let d = '';
                    if (Math.abs(childCenterX - managerCenterX) <= 1) {
                        d = `M ${managerCenterX} ${managerBottomY} L ${managerCenterX} ${p2.y}`;
                    } else {
                        const midY = Math.round(managerBottomY + (p2.y - managerBottomY) / 2);
                        d = `M ${managerCenterX} ${managerBottomY} L ${managerCenterX} ${midY} L ${childCenterX} ${midY} L ${childCenterX} ${p2.y}`;
                    }
                    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                    path.setAttribute('d', d);
                    path.setAttribute('class', 'link');
                    path.setAttribute('data-mgr-id', n.ID);
                    path.setAttribute('data-child-id', ch.ID);
                    gLinks.appendChild(path);
                }
                return;
            }

            // Determine if children are stacked vertically as leaf cards
            const onlyLeafPlaced = visibleChildren.length > 0 && visibleChildren.every(ch => {
                const chChildren = (ch._children || []).filter(grand => positions.has(grand));
                return chChildren.length === 0;
            });

            if (onlyLeafPlaced) {
                // Sibling leaf nodes stacked vertically in a single column directly under the manager.
                // Draw clean inter-node segments only:
                // managerBottom -> Child 1 top, Child 1 bottom -> Child 2 top, etc.
                const sortedChildren = [...visibleChildren].sort((a, b) => {
                    const yA = positions.get(a)?.y || 0;
                    const yB = positions.get(b)?.y || 0;
                    return yA - yB;
                });

                let prevBottom = managerBottomY;
                sortedChildren.forEach(ch => {
                    const p2 = positions.get(ch);
                    if (!p2) return;
                    const chTop = p2.y;
                    if (chTop > prevBottom) {
                        const segPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                        segPath.setAttribute('d', `M ${managerCenterX} ${prevBottom} L ${managerCenterX} ${chTop}`);
                        segPath.setAttribute('class', 'link');
                        segPath.setAttribute('data-mgr-id', n.ID);
                        segPath.setAttribute('data-child-id', ch.ID);
                        gLinks.appendChild(segPath);
                    }
                    prevBottom = chTop + NODE_H;
                });
            } else {
                // Multi-branch horizontal layout: Calculate a clean, non-overlapping orthogonal bus bar
                let staffBlockBottom = managerBottomY;
                let visibleStaff = [];
                if (n._staff && n._staff.length > 0) {
                    visibleStaff = n._staff.filter(st => positions.has(st));
                    if (visibleStaff.length > 0) {
                        const staffYs = visibleStaff.map(st => positions.get(st).y);
                        const lastStaffY = Math.max(...staffYs);
                        staffBlockBottom = lastStaffY + NODE_H;
                        visibleStaff.forEach(st => {
                            if (st._staffChildrenExpanded) {
                                staffBlockBottom = Math.max(staffBlockBottom, getPlacedBottom(st));
                            }
                        });
                    }
                }

                const childYs = visibleChildren.map(ch => positions.get(ch)?.y || managerBottomY);
                const minChildY = Math.min(...childYs);
                
                let busY;
                if (visibleStaff.length > 0) {
                    const BUS_CHILD_GAP = Math.min(20, V_GAP / 3) * 1.5;
                    busY = Math.round(staffBlockBottom + V_GAP - BUS_CHILD_GAP);
                } else {
                    busY = Math.round(managerBottomY + (minChildY - managerBottomY) * NO_STAFF_BUS_RATIO);
                }

                // Guard: busY must always sit strictly between manager bottom and children top
                if (busY <= managerBottomY + 6) busY = Math.round(managerBottomY + (minChildY - managerBottomY) / 2);
                if (busY >= minChildY - 6) busY = Math.round(managerBottomY + (minChildY - managerBottomY) / 2);

                const xCoords = visibleChildren.map(ch => Math.round(positions.get(ch).x + (ch._w || NODE_W_MIN) / 2));
                const minX = Math.min(managerCenterX, ...xCoords);
                const maxX = Math.max(managerCenterX, ...xCoords);

                // 1. Stem from manager down to the horizontal bus bar
                const stemPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                stemPath.setAttribute('d', `M ${managerCenterX} ${managerBottomY} L ${managerCenterX} ${busY}`);
                stemPath.setAttribute('class', 'link');
                stemPath.setAttribute('data-mgr-id', n.ID);
                gLinks.appendChild(stemPath);

                // 2. Continuous horizontal bus bar spanning from leftmost to rightmost drop (never overlapped)
                if (maxX > minX) {
                    const barPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                    barPath.setAttribute('d', `M ${minX} ${busY} L ${maxX} ${busY}`);
                    barPath.setAttribute('class', 'link bus-bar');
                    barPath.setAttribute('data-mgr-id', n.ID);
                    gLinks.appendChild(barPath);
                }

                // 3. Vertical drops from the bus bar to the top of each child
                visibleChildren.forEach(ch => {
                    const p2 = positions.get(ch);
                    if (!p2) return;
                    const childCenterX = Math.round(p2.x + (ch._w || NODE_W_MIN) / 2);
                    const dropPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
                    dropPath.setAttribute('d', `M ${childCenterX} ${busY} L ${childCenterX} ${p2.y}`);
                    dropPath.setAttribute('class', 'link');
                    dropPath.setAttribute('data-mgr-id', n.ID);
                    dropPath.setAttribute('data-child-id', ch.ID);
                    gLinks.appendChild(dropPath);
                });
            }
        }
    });
}


function renderNodes(){
  gNodes.innerHTML='';
  data.forEach(n=>{
    const isStaff = n.RelationType && (n.RelationType === 'personal' || n.RelationType === 'personalstaff' || n.RelationType === 'staff');
    if (isStaff && n.ManagerID) {
        const manager = nodesById.get(n.ManagerID);
        const managerVisible = !!(manager && positions.has(manager) && (VISIBLE_NODE_SET === null || VISIBLE_NODE_SET.has(manager.ID)));
        const managerIsStaff = !!(manager && manager.RelationType && (manager.RelationType === 'personal' || manager.RelationType === 'personalstaff' || manager.RelationType === 'staff'));
        if (managerVisible && manager && !managerIsStaff && !manager._staffVisible) {
            return;
        }
    }

    if(isHiddenByCollapse(n)) return;
    const pos = positions.get(n); if(!pos) return;
    const g = document.createElementNS('http://www.w3.org/2000/svg','g');
    g.setAttribute('class','node');
    g.setAttribute('data-id', n.ID);
    g.setAttribute('transform', `translate(${pos.x},${pos.y})`);
    g.style.cursor = dragEnabled ? 'grab' : 'pointer';
    if(!n.ManagerID) g.classList.add('no-manager');

    const rank = (n.Rank || '').toLowerCase();
    if (rank === 'maj' || rank === 'capt') {
        g.classList.add('rank-highlight-officer');
    } else if (rank === 'wo' || rank === 'swo') {
        g.classList.add('rank-highlight-senior-nco');
    } else if (rank === 'sgt') {
        g.classList.add('rank-highlight-nco');
    }

    if (isStaff) {
        g.classList.add('staff');
    }

    // Create card link wrapper for the card body
    const cardLink = document.createElementNS('http://www.w3.org/2000/svg', 'a');
    cardLink.setAttribute('class', 'node-content-link');
    cardLink.setAttribute('role', 'link');
    cardLink.setAttribute('aria-label', `Profile: ${n.Rank || ''} ${n.Name || ''}`);
    cardLink.style.cursor = dragEnabled ? 'grab' : 'pointer';

    if (!dragEnabled) {
        const profileUrl = `profile.html?id=${encodeURIComponent(n.ID)}`;
        cardLink.setAttribute('href', profileUrl);
        cardLink.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', profileUrl);
        cardLink.setAttribute('target', '_blank');
    }

    // Solid opaque backing rect ensuring lines or grid never bleed through card content
    const baseRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    baseRect.setAttribute('class', 'node-base-bg');
    baseRect.setAttribute('width', n._w || NODE_W_MIN);
    baseRect.setAttribute('height', NODE_H);
    baseRect.setAttribute('rx', 6);
    baseRect.setAttribute('ry', 6);
    baseRect.setAttribute('fill', '#0a0f1c');
    cardLink.appendChild(baseRect);

    const rect = document.createElementNS('http://www.w3.org/2000/svg','rect');
    rect.setAttribute('class','panel');
    rect.setAttribute('width', n._w || NODE_W_MIN);
    rect.setAttribute('height', NODE_H);
    rect.setAttribute('rx', 6);
    rect.setAttribute('ry', 6);
    cardLink.appendChild(rect);
    g.appendChild(cardLink);

    if(n._children && n._children.length){
      let skipDefaultToggle = false;
      if (isStaff && n.ManagerID) {
        const manager = nodesById.get(n.ManagerID);
        const managerVisible = !!(manager && positions.has(manager) && (VISIBLE_NODE_SET === null || VISIBLE_NODE_SET.has(manager.ID)));
        if (managerVisible && manager && manager._staffVisible) {
          skipDefaultToggle = true;
        }
      }
      if (!skipDefaultToggle) {
        const btng = document.createElementNS('http://www.w3.org/2000/svg','g');
        btng.setAttribute('class','toggle');
        const nodeWidth = n._w || NODE_W_MIN;
        const cx = nodeWidth / 2;
        const cy = NODE_H;
        const c = document.createElementNS('http://www.w3.org/2000/svg','circle');
        c.setAttribute('cx', cx); c.setAttribute('cy', cy); c.setAttribute('r', 10); c.setAttribute('fill', '#082226'); c.setAttribute('stroke','#5eeaff'); c.setAttribute('stroke-width','1');
        btng.appendChild(c);
        const t = document.createElementNS('http://www.w3.org/2000/svg','text');
        t.setAttribute('x', cx); t.setAttribute('y', cy + 4); t.setAttribute('text-anchor','middle'); t.setAttribute('font-size','14'); t.setAttribute('fill','#7ffcff');
        t.textContent = n._collapsed ? '+' : '−';
        btng.appendChild(t);
        btng.addEventListener('click', (e)=>{
          e.stopPropagation();
          n._collapsed = !n._collapsed;
          layoutAndRender();
          const customTooltip = document.getElementById('customTooltip');
          if (customTooltip) {
              customTooltip.style.display = 'none';
          }
        });

        const customTooltip = document.getElementById('customTooltip');

        btng.addEventListener('mouseover', (e) => {
            const commanderPostingParts = (n.Posting || 'Commander').split(',').map(s => s.trim());
            let immediatePosting = commanderPostingParts[commanderPostingParts.length - 1];
            if (immediatePosting.endsWith(' HQ')) {
              immediatePosting = immediatePosting.slice(0, -3).trim();
            }
            const tooltipText = n._collapsed ? `Show ${immediatePosting}` : `Hide ${immediatePosting}`;
            customTooltip.textContent = tooltipText;
            customTooltip.style.display = 'block';

            const bbox = btng.getBoundingClientRect();
            customTooltip.style.left = `${bbox.left + bbox.width / 2 - customTooltip.offsetWidth / 2}px`;
            customTooltip.style.top = `${bbox.top - customTooltip.offsetHeight - 5}px`;
        });

        btng.addEventListener('mouseout', (e) => {
            customTooltip.style.display = 'none';
        });
        g.appendChild(btng);
      }
    }

    if (!isStaff && n._staff && n._staff.length > 0 && !n._collapsed) {
        const staffToggleBtn = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        staffToggleBtn.setAttribute('class', 'toggle staff-toggle');

        let btnCx, btnCy;
        if (n._staffVisible) {
            btnCx = (n._w || NODE_W_MIN) - 15;
            btnCy = 15;
        } else {
            btnCx = (n._w || NODE_W_MIN) / 2 + 40;
            btnCy = NODE_H + 22;
        }

        const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
        c.setAttribute('cx', btnCx);
        c.setAttribute('cy', btnCy);
        c.setAttribute('r', 10);
        c.setAttribute('fill', '#082226');
        c.setAttribute('stroke', '#5eeaff');
        c.setAttribute('stroke-width', '1');
        staffToggleBtn.appendChild(c);
        const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        t.setAttribute('x', btnCx);
        t.setAttribute('y', n._staffVisible ? btnCy + 4 : btnCy + 6.5);
        t.setAttribute('text-anchor', 'middle');
        t.setAttribute('font-size', '14');
        t.setAttribute('fill', '#7ffcff');
        t.textContent = n._staffVisible ? '−' : '*';
        staffToggleBtn.appendChild(t);
        staffToggleBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            n._staffVisible = !n._staffVisible;
            if (!n._staffVisible && Array.isArray(n._staff)) {
                n._staff.forEach(st => { if (st) st._staffChildrenExpanded = false; });
            }
            layoutAndRender();
            const customTooltip = document.getElementById('customTooltip');
            if (customTooltip) {
                customTooltip.style.display = 'none';
            }
        });

        staffToggleBtn.addEventListener('mouseover', (e) => {
            const customTooltip = document.getElementById('customTooltip');

            const nodeElement = g;
            const rectPanel = nodeElement.querySelector('rect.panel');

            nodeElement._originalFilter = nodeElement.style.filter;
            if (rectPanel) {
                rectPanel._originalStrokeWidth = rectPanel.style.strokeWidth;
            }

            nodeElement.style.filter = 'none';
            if (rectPanel) {
                rectPanel.style.strokeWidth = '1.25';
            }

            const circle = staffToggleBtn.querySelector('circle');
            const text = staffToggleBtn.querySelector('text');
            if (circle) {
                circle.style.fill = 'var(--accent)';
                circle.style.stroke = 'var(--accent)';
            }
            if (text) {
                text.style.fill = 'var(--bg)';
            }

            const commanderPostingParts = (n.Posting || 'Commander').split(',').map(s => s.trim());
            const immediatePosting = commanderPostingParts[commanderPostingParts.length - 1];
            const tooltipText = n._staffVisible ? `Hide ${immediatePosting}` : `Show ${immediatePosting}`;
            customTooltip.textContent = tooltipText;
            customTooltip.style.display = 'block';

            const bbox = staffToggleBtn.getBoundingClientRect();
            customTooltip.style.left = `${bbox.left + bbox.width / 2 - customTooltip.offsetWidth / 2}px`;
            customTooltip.style.top = `${bbox.top - customTooltip.offsetHeight - 5}px`;
        });

        staffToggleBtn.addEventListener('mouseout', (e) => {
            const customTooltip = document.getElementById('customTooltip');

            const nodeElement = g;
            const rectPanel = nodeElement.querySelector('rect.panel');

            nodeElement.style.filter = nodeElement._originalFilter || '';
            if (rectPanel) {
                rectPanel.style.strokeWidth = rectPanel._originalStrokeWidth || '';
            }

            const circle = staffToggleBtn.querySelector('circle');
            const text = staffToggleBtn.querySelector('text');
            if (circle) {
                circle.style.fill = '';
                circle.style.stroke = '';
            }
            if (text) {
                text.style.fill = '';
            }

            customTooltip.style.display = 'none';
        });
        g.appendChild(staffToggleBtn);
    }

    if (isStaff && n._staff && n._staff.length > 0) {
        let inRightSideContext = false;
        if (n.ManagerID) {
            const manager = nodesById.get(n.ManagerID);
            const managerVisible = !!(manager && positions.has(manager) && (VISIBLE_NODE_SET === null || VISIBLE_NODE_SET.has(manager.ID)));
            inRightSideContext = !!(managerVisible && manager && manager._staffVisible);
        }
        if (!inRightSideContext) {
            const staffToggleBtn = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            staffToggleBtn.setAttribute('class', 'toggle staff-toggle classical');

            let btnCx, btnCy;
            if (n._staffVisible) {
                btnCx = (n._w || NODE_W_MIN) - 15;
                btnCy = 15;
            } else {
                btnCx = (n._w || NODE_W_MIN) / 2 + 40;
                btnCy = NODE_H + 22;
            }

            const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            c.setAttribute('cx', btnCx);
            c.setAttribute('cy', btnCy);
            c.setAttribute('r', 10);
            c.setAttribute('fill', '#082226');
            c.setAttribute('stroke', '#5eeaff');
            c.setAttribute('stroke-width', '1');
            staffToggleBtn.appendChild(c);

            const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            t.setAttribute('x', btnCx);
            t.setAttribute('y', n._staffVisible ? btnCy + 4 : btnCy + 6.5);
            t.setAttribute('text-anchor', 'middle');
            t.setAttribute('font-size', '14');
            t.setAttribute('fill', '#7ffcff');
            t.textContent = n._staffVisible ? '−' : '*';
            staffToggleBtn.appendChild(t);

            staffToggleBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                n._staffVisible = !n._staffVisible;
                layoutAndRender();
                const customTooltip = document.getElementById('customTooltip');
                if (customTooltip) customTooltip.style.display = 'none';
            });

            staffToggleBtn.addEventListener('mouseover', () => {
                const customTooltip = document.getElementById('customTooltip');
                const circle = staffToggleBtn.querySelector('circle');
                const text = staffToggleBtn.querySelector('text');
                if (circle) { circle.style.fill = 'var(--accent)'; circle.style.stroke = 'var(--accent)'; }
                if (text) { text.style.fill = 'var(--bg)'; }
                const commanderPostingParts = (n.Posting || 'Staff').split(',').map(s => s.trim());
                const immediatePosting = commanderPostingParts[commanderPostingParts.length - 1];
                const tooltipText = n._staffVisible ? `Hide ${immediatePosting}` : `Show ${immediatePosting}`;
                if (customTooltip) {
                    customTooltip.textContent = tooltipText;
                    customTooltip.style.display = 'block';
                    const bbox = staffToggleBtn.getBoundingClientRect();
                    customTooltip.style.left = `${bbox.left + bbox.width / 2 - customTooltip.offsetWidth / 2}px`;
                    customTooltip.style.top = `${bbox.top - customTooltip.offsetHeight - 5}px`;
                }
            });
            staffToggleBtn.addEventListener('mouseout', () => {
                const circle = staffToggleBtn.querySelector('circle');
                const text = staffToggleBtn.querySelector('text');
                if (circle) { circle.style.fill = ''; circle.style.stroke = ''; }
                if (text) { text.style.fill = ''; }
                const customTooltip = document.getElementById('customTooltip');
                if (customTooltip) customTooltip.style.display = 'none';
            });

            g.appendChild(staffToggleBtn);
        }
    }

    if (isStaff && n._children && n._children.length > 0 && n.ManagerID) {
        const manager = nodesById.get(n.ManagerID);
        const managerVisible = !!(manager && positions.has(manager) && (VISIBLE_NODE_SET === null || VISIBLE_NODE_SET.has(manager.ID)));
        if (managerVisible && manager && manager._staffVisible) {
            const rightToggle = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            rightToggle.setAttribute('class', 'toggle staff-undercommand-toggle');
            const btnCx = (n._w || NODE_W_MIN) + RIGHT_ELBOW_OFFSET;
            const btnCy = NODE_H / 2;
            const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            c.setAttribute('cx', btnCx);
            c.setAttribute('cy', btnCy);
            c.setAttribute('r', 10);
            c.setAttribute('fill', '#082226');
            c.setAttribute('stroke', '#5eeaff');
            c.setAttribute('stroke-width', '1');
            rightToggle.appendChild(c);
            const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            t.setAttribute('x', btnCx);
            t.setAttribute('y', btnCy + 4);
            t.setAttribute('text-anchor', 'middle');
            t.setAttribute('font-size', '14');
            t.setAttribute('fill', '#7ffcff');
            t.textContent = n._staffChildrenExpanded ? '−' : '+';
            rightToggle.appendChild(t);

            rightToggle.addEventListener('click', (e) => {
                e.stopPropagation();
                if (!n._staffChildrenExpanded) {
                    if (manager && Array.isArray(manager._staff)) {
                        manager._staff.forEach(st => { if (st && st.ID !== n.ID) st._staffChildrenExpanded = false; });
                    }
                }
                n._staffChildrenExpanded = !n._staffChildrenExpanded;
                layoutAndRender();
            });

            g.appendChild(rightToggle);
        }
    }

    if (isStaff && n._staffChildrenExpanded && Array.isArray(n._staff) && n._staff.length > 0 && n.ManagerID) {
        const manager = nodesById.get(n.ManagerID);
        const managerVisible = !!(manager && positions.has(manager) && (VISIBLE_NODE_SET === null || VISIBLE_NODE_SET.has(manager.ID)));
        if (managerVisible && manager && manager._staffVisible) {
            const p1 = positions.get(n);
            if (p1) {
                const visibleChildren = (n._children || []).filter(ch => positions.has(ch) && !isHiddenByCollapse(ch));
                if (visibleChildren.length > 0) {
                    const xCenters = visibleChildren.map(ch => positions.get(ch).x + (ch._w || NODE_W_MIN) / 2);
                    const minX = Math.min(...xCenters);
                    const maxX = Math.max(...xCenters);
                    const centerX = (minX + maxX) / 2;
                    const verticalDrop = 12;
                    const localX = (centerX - p1.x) + 25;
                    const localY = (NODE_H / 2) + verticalDrop;

                    const sosToggle = document.createElementNS('http://www.w3.org/2000/svg', 'g');
                    sosToggle.setAttribute('class', 'toggle staff-of-staff-toggle');
                    const c2 = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
                    c2.setAttribute('cx', localX);
                    c2.setAttribute('cy', localY);
                    c2.setAttribute('r', 9);
                    c2.setAttribute('fill', '#082226');
                    c2.setAttribute('stroke', '#5eeaff');
                    c2.setAttribute('stroke-width', '1');
                    sosToggle.appendChild(c2);
                    const t2 = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                    t2.setAttribute('x', localX);
                    t2.setAttribute('y', localY + 3);
                    t2.setAttribute('text-anchor', 'middle');
                    t2.setAttribute('font-size', '12');
                    t2.setAttribute('fill', '#7ffcff');
                    t2.textContent = n._staffOfStaffVisible ? '−' : '+';
                    sosToggle.appendChild(t2);

                    sosToggle.addEventListener('click', (e) => {
                        e.stopPropagation();
                        n._staffOfStaffVisible = !n._staffOfStaffVisible;
                        layoutAndRender();
                    });

                    g.appendChild(sosToggle);
                }
            }
        }
    }

    // Profile Picture on the left with very thin margins
    // Node Height = 86. Margin = 4px. Image size = 78x78.
    const imgX = 4;
    const imgY = 4;
    const imgW = 78;
    const imgH = 78;

    // Clip image to have rounded corners matching 6px rx/ry of node.
    const imageClipId = `clip-${n.ID}`;
    const clipPath = document.createElementNS('http://www.w3.org/2000/svg', 'clipPath');
    clipPath.setAttribute('id', imageClipId);
    const clipRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    clipRect.setAttribute('x', imgX);
    clipRect.setAttribute('y', imgY);
    clipRect.setAttribute('width', imgW);
    clipRect.setAttribute('height', imgH);
    clipRect.setAttribute('rx', 6);
    clipRect.setAttribute('ry', 6);
    clipPath.appendChild(clipRect);
    cardLink.appendChild(clipPath);

    const img = document.createElementNS('http://www.w3.org/2000/svg', 'image');
    img.setAttribute('x', imgX);
    img.setAttribute('y', imgY);
    img.setAttribute('width', imgW);
    img.setAttribute('height', imgH);
    img.setAttribute('clip-path', `url(#${imageClipId})`);
    img.setAttribute('href', 'images/default.png'); // Default placeholder
    img.style.cursor = 'inherit';

    // Async load actual photo
    if (n.Photo) {
        const baseUrl = n.Photo.split('?')[0];
        const version = photoVersions.get(baseUrl);
        const actualUrl = version ? `${baseUrl}?v=${version}` : baseUrl;
        
        const tempImg = new Image();
        tempImg.onload = () => {
            img.setAttribute('href', actualUrl);
        };
        tempImg.onerror = () => {
            img.setAttribute('href', 'images/default.png');
        };
        tempImg.src = actualUrl;
        
        // Revalidate version in the background
        revalidatePhotoVersion(baseUrl, img).catch(() => {});
    }

    cardLink.appendChild(img);

    const nameText = `${n["Rank"]? n["Rank"] + ' ' : ''}${n["Name"] || '(Unnamed)'}`;
    const name = document.createElementNS('http://www.w3.org/2000/svg','text');
    name.setAttribute('class','name'); name.setAttribute('x',94); name.setAttribute('y',28);
    name.textContent = nameText;
    name.style.cursor = 'inherit';
    name.setAttribute('font-size','15');
    cardLink.appendChild(name);

    const role = document.createElementNS('http://www.w3.org/2000/svg','text');
    role.setAttribute('class','role'); role.setAttribute('x',94); role.setAttribute('y',47);
    role.textContent = n["Appt"] || '';
    role.setAttribute('font-size','13');
    role.setAttribute('fill', '#93b5d3'); // muted color matching --muted
    cardLink.appendChild(role);

    const dept = document.createElementNS('http://www.w3.org/2000/svg','text');
    dept.setAttribute('class','dept'); dept.setAttribute('x',94); dept.setAttribute('y',66);
    dept.textContent = n.Arms || n.Department || '';
    dept.setAttribute('font-size','12');
    dept.setAttribute('fill', '#93b5d3');
    cardLink.appendChild(dept);

    const rankText = (n.Rank || '').toLowerCase();
    const appt = (n.Appt || '').toLowerCase();
    const qual = (n.Qual || '').toLowerCase();
    
    const hasText = (...searchTexts) => {
        const allFields = [rankText, appt, qual];
        return searchTexts.some(text => {
            const pattern = new RegExp(`(^|\\W)${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\W|$)`, 'i');
            return allFields.some(field => pattern.test(field));
        });
    };

    if (hasText('apc dvr', 'apc driver')) {
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'image');
        const iconSize = 50;
        const iconPadding = 5;
        icon.setAttribute('href', 'images/apc.png');
        icon.setAttribute('width', iconSize);
        icon.setAttribute('height', iconSize);
        icon.setAttribute('x', (n._w || NODE_W_MIN) - iconSize - iconPadding);
        icon.setAttribute('y', NODE_H - iconSize - iconPadding);
        icon.setAttribute('filter', 'url(#glowIcon)');
        cardLink.appendChild(icon);
    } else if (hasText('dvr', 'driver')) {
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'image');
        const iconSize = 40;
        const iconPadding = 5;
        icon.setAttribute('href', 'images/dvr.png');
        icon.setAttribute('width', iconSize);
        icon.setAttribute('height', iconSize);
        icon.setAttribute('x', (n._w || NODE_W_MIN) - iconSize - iconPadding);
        icon.setAttribute('y', NODE_H - iconSize - iconPadding);
        icon.setAttribute('filter', 'url(#glowIcon)');
        cardLink.appendChild(icon);
    } else if (hasText('tbv', 'tav')) {
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'image');
        const iconSize = 40;
        const iconPadding = 5;
        icon.setAttribute('href', 'images/tbv icon.png');
        icon.setAttribute('width', iconSize);
        icon.setAttribute('height', iconSize);
        icon.setAttribute('x', (n._w || NODE_W_MIN) - iconSize - iconPadding);
        icon.setAttribute('y', NODE_H - iconSize - iconPadding);
        icon.setAttribute('filter', 'url(#glowIcon)');
        cardLink.appendChild(icon);
    } else if (hasText('ck', 'cook')) {
        const icon = document.createElementNS('http://www.w3.org/2000/svg', 'image');
        const iconSize = 40;
        const iconPadding = 5;
        icon.setAttribute('href', 'images/ck.png');
        icon.setAttribute('width', iconSize);
        icon.setAttribute('height', iconSize);
        icon.setAttribute('x', (n._w || NODE_W_MIN) - iconSize - iconPadding);
        icon.setAttribute('y', NODE_H - iconSize - iconPadding);
        icon.setAttribute('filter', 'url(#glowIcon)');
        cardLink.appendChild(icon);
    }

    if (isStaff) {
        let actingAsRoot = false;
        if (!n.ManagerID) {
            actingAsRoot = true;
        } else {
            const manager = nodesById.get(n.ManagerID);
            const managerVisibleByAccess = !!(manager && (VISIBLE_NODE_SET === null || VISIBLE_NODE_SET.has(manager.ID)));
            const managerPlaced = !!(manager && positions.has(manager));
            if (!managerVisibleByAccess || !managerPlaced) actingAsRoot = true;
        }

        if (actingAsRoot && n._subordinateCount > 0) {
            const countText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            const nodeWidth = n._w || NODE_W_MIN;
            const showCount = n._subordinateCount + 1;
            countText.setAttribute('x', nodeWidth + 28);
            countText.setAttribute('y', NODE_H / 2 + 6);
            countText.setAttribute('class', 'subordinate-count');
            countText.setAttribute('text-anchor', 'start');
            countText.textContent = showCount;
            g.appendChild(countText);
        } else if (n._commandTeamCount > 0) {
            const manager = nodesById.get(n.ManagerID);
            if (manager && manager._staff && manager._staff.length > 0 && manager._staff[0].ID === n.ID) {
                const countText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
                const nodeWidth = n._w || NODE_W_MIN;
                countText.setAttribute('x', nodeWidth + 28);
                countText.setAttribute('y', NODE_H / 2 + 6);
                countText.setAttribute('class', 'command-team-count');
                countText.setAttribute('text-anchor', 'start');
                countText.textContent = n._commandTeamCount;
                g.appendChild(countText);
            }
        }
    } else if (!isStaff && n._subordinateCount > 0) {
        const countText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        const nodeWidth = n._w || NODE_W_MIN;
        const showCount = n._subordinateCount + 1;
        countText.setAttribute('x', nodeWidth + 28);
        countText.setAttribute('y', NODE_H / 2 + 6);
        countText.setAttribute('class', 'subordinate-count');
        countText.setAttribute('text-anchor', 'start');
        countText.textContent = showCount;
        g.appendChild(countText);
    }

    if (!isStaff && (!n._children || n._children.length === 0)) {
        let isLastLeafNode = false;

        if (!n.ManagerID) {
            const siblings = data.filter(d => !d.ManagerID && (!d._children || d._children.length === 0));
            isLastLeafNode = siblings.length === 1;
        } else {
            const parent = nodesById.get(n.ManagerID);
            if (parent && parent._children) {
                const lastChild = parent._children[parent._children.length - 1];
                isLastLeafNode = lastChild.ID === n.ID;
            }
        }

        if (isLastLeafNode) {
            const plusSignGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
            plusSignGroup.setAttribute('class', 'plus-sign');

            const nodeWidth = n._w || NODE_W_MIN;
            const plusX = nodeWidth / 2;
            const plusY = NODE_H + 25;

            const plusCircle = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
            plusCircle.setAttribute('cx', plusX);
            plusCircle.setAttribute('cy', plusY);
            plusCircle.setAttribute('r', '12');
            plusCircle.setAttribute('fill', '#082226');
            plusCircle.setAttribute('stroke', '#FFD700');
            plusCircle.setAttribute('stroke-width', '2');
            plusSignGroup.appendChild(plusCircle);

            const plusText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            plusText.setAttribute('x', plusX);
            plusText.setAttribute('y', plusY + 4);
            plusText.setAttribute('text-anchor', 'middle');
            plusText.setAttribute('font-size', '18');
            plusText.setAttribute('font-weight', 'bold');
            plusText.setAttribute('fill', '#FFD700');
            plusText.textContent = '+';
            plusSignGroup.appendChild(plusText);

            plusSignGroup.style.cursor = 'pointer';
            plusSignGroup.setAttribute('role', 'button');
            plusSignGroup.setAttribute('tabindex', '0');

            let plusActivated = false;
            const onPlusActivate = (e) => {
                try { e.preventDefault(); } catch(_) {}
                try { e.stopPropagation(); } catch(_) {}
                if (plusActivated) return;
                plusActivated = true;
                setTimeout(()=>{ plusActivated = false; }, 350);
                addNewSubordinate(n);
            };

            try { plusSignGroup.addEventListener('pointerdown', onPlusActivate, { passive: false }); } catch(_) {}
            try { plusSignGroup.addEventListener('touchstart', onPlusActivate, { passive: false }); } catch(_) {}
            plusSignGroup.addEventListener('click', onPlusActivate);

            plusSignGroup.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    onPlusActivate(e);
                }
            });

            g.appendChild(plusSignGroup);
        }
    }

    cardLink.addEventListener('mousedown', (ev) => nodeMouseDown(ev, n));
    cardLink.addEventListener('touchstart', (ev) => nodeTouchStart(ev, n), { passive: true });
    cardLink.addEventListener('contextmenu', (ev) => nodeContextMenu(ev, n));
    cardLink.addEventListener('click', (ev) => nodeClick(ev, n));
    cardLink.addEventListener('dblclick', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        safeOpenOverlay(n);
    });

    gNodes.appendChild(g);
  });
}

async function addNewSubordinate(parentNode) {
    function generateUniqueArmyNo() {
        const existingArmyNos = data.map(d => d["Army No"]);
        let armyNo;
        do {
            const randomNum = Math.floor(Math.random() * 10000);
            armyNo = `NO-${String(randomNum).padStart(4, '0')}`;
        } while (existingArmyNos.includes(armyNo));
        return armyNo;
    }

    const newArmyNo = generateUniqueArmyNo();
    const newEntry = {
        "ID": newArmyNo,
        "ManagerID": parentNode["ManagerID"] || parentNode["Army No"],
        "Ser": (data.length + 1).toString(),
        "Army No": newArmyNo,
        "Rank": "NEW",
        "Name": "New Personnel",
        "Appt": "Subordinate",
        "Prev Unit": "",
        "Arms": parentNode["Arms"] || "",
        "Joined Army": "",
        "Retd Dt": "",
        "Dist": "",
        "House": "",
        "Marital Status": "",
        "Children": "",
        "Posting": parentNode["Posting"] || "",
        "Qual": "",
        "Course": "",
        "Cadre": "",
        "IPFT": "",
        "RET": "",
        "Med": "",
        "Passport No": "",
        "Med Cat": "A (AYE)",
        "Flt No": "",
        "Pers Mobile": "",
        "Family Mobile": "",
        "Blood Gp": "",
        "Specialist": "",
        "Rmk": "",
        "Photo": "",
        "RelationType": parentNode["RelationType"] || "undercommand",
    };

    const prevSnapshot = JSON.stringify(data);
    pushHistory();
    data.push(newEntry);
    buildTree();
    if (typeof calculatePostings === 'function') calculatePostings();
    layoutAndRender();

    const saved = await saveDataToServer(data);
    if (saved) {
        showSaveNotification('New subordinate added successfully!', 'success');
    } else {
        // Revert optimistic update since the server rejected the save
        if (typeof historyStack !== 'undefined' && Array.isArray(historyStack) && historyStack.length > 0) {
            historyStack.pop();
            if (typeof updateUndoRedoButtons === 'function') updateUndoRedoButtons();
        }
        data.length = 0;
        data.push(...JSON.parse(prevSnapshot));
        buildTree();
        layoutAndRender();
        showSaveNotification('Failed to add new subordinate.', 'error');
    }
}

/* ---------------- Pan & Zoom ---------------- */
let scale=1, origin={x:0,y:0}, isPanning=false, last={x:0,y:0};
let INITIAL_CENTER_DONE = false;
let touchInProgress = false;

// Targets for smooth animation
let targetScale = 1;
let targetOrigin = { x: 0, y: 0 };
let zoomAnimationId = null;

function smoothZoomLoop() {
  const lerpFactor = 0.12; // Lower is smoother
  
  const diffScale = targetScale - scale;
  const diffOriginX = targetOrigin.x - origin.x;
  const diffOriginY = targetOrigin.y - origin.y;
  
  if (Math.abs(diffScale) < 0.0001 && Math.abs(diffOriginX) < 0.01 && Math.abs(diffOriginY) < 0.01) {
    scale = targetScale;
    origin.x = targetOrigin.x;
    origin.y = targetOrigin.y;
    updateViewBox();
    zoomAnimationId = null;
    if (svg && !isPanning && !touchInProgress) {
        svg.classList.remove('is-transforming');
    }
    return;
  }
  
  scale += diffScale * lerpFactor;
  origin.x += diffOriginX * lerpFactor;
  origin.y += diffOriginY * lerpFactor;
  
  updateViewBox();
  zoomAnimationId = requestAnimationFrame(smoothZoomLoop);
}

function updateViewBox(){
  if (!svg) return;
  const vbW = 1600/scale, vbH = 900/scale;
  svg.setAttribute('viewBox', `${origin.x} ${origin.y} ${vbW} ${vbH}`);
}

if (svg) {
    svg.addEventListener('wheel', (e)=>{
        e.preventDefault();
        const {left,top,width,height} = svg.getBoundingClientRect();
        const mx = (e.clientX - left)/width; const my = (e.clientY - top)/height;
        const factor = Math.exp(-e.deltaY * 0.0015);
        const newTargetScale = Math.min(3, Math.max(0.25, targetScale*factor));
        
        // Calculate the current world coordinates of the mouse based on the current actual scale/origin
        const mouseWorldX = origin.x + mx * (1600 / scale);
        const mouseWorldY = origin.y + my * (900 / scale);
        
        // Calculate new target origin based on the new target scale, anchoring the current mouse position
        targetOrigin.x = mouseWorldX - mx * (1600 / newTargetScale);
        targetOrigin.y = mouseWorldY - my * (900 / newTargetScale);
        targetScale = newTargetScale;
        
        if (svg) svg.classList.add('is-transforming');
        if (!zoomAnimationId) {
            zoomAnimationId = requestAnimationFrame(smoothZoomLoop);
        }
    },{passive:false});

    svg.addEventListener('mousedown', (e)=>{
        if (touchInProgress) return;
        if(e.target===svg){
            isPanning=true;
            last.x=e.clientX;
            last.y=e.clientY;
            
            // Sync targets when starting a pan
            targetOrigin.x = origin.x;
            targetOrigin.y = origin.y;
            targetScale = scale;
            
            svg.classList.add('is-transforming');
        }
    });
}
window.addEventListener('mouseup', ()=> {
    if (touchInProgress) return;
    isPanning=false;
    if (!zoomAnimationId && svg) {
        svg.classList.remove('is-transforming');
    }
});
window.addEventListener('mousemove', (e)=>{
    if (touchInProgress) return;
    if(!isPanning) return;
    const dx = e.clientX - last.x, dy = e.clientY - last.y; last={x:e.clientX,y:e.clientY};
    const vbW = 1600/scale, vbH = 900/scale;
    if (!svg) return;
    const px = dx*(vbW/svg.clientWidth), py = dy*(vbH/svg.clientHeight);
    origin.x -= px; origin.y -= py;
    
    // Sync targets
    targetOrigin.x = origin.x;
    targetOrigin.y = origin.y;
    targetScale = scale;
    if (zoomAnimationId) {
        cancelAnimationFrame(zoomAnimationId);
        zoomAnimationId = null;
    }
    
    updateViewBox();
});

/* ---------------- Touch Pan & Zoom ---------------- */
let initialPinchDistance = 0;
let isPinching = false;
let isTouchPanning = false;
let activeTouches = new Map();

function getTouchDistance(e) {
    const t1 = e.touches[0];
    const t2 = e.touches[1];
    return Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
}

function getTouchCenter(e) {
    const t1 = e.touches[0];
    const t2 = e.touches[1];
    return {
        x: (t1.clientX + t2.clientX) / 2,
        y: (t1.clientY + t2.clientY) / 2,
    };
}

document.addEventListener('touchmove', (e) => {
    if (!svg) return;
    const inOverlay = e.target && e.target.closest && e.target.closest('#overlay');
    if (inOverlay) {
        return;
    }

    e.preventDefault();
    
    Array.from(e.touches).forEach(touch => {
        if (activeTouches.has(touch.identifier)) {
            activeTouches.set(touch.identifier, { 
                x: touch.clientX, 
                y: touch.clientY 
            });
        }
    });

    if (e.touches.length === 2 && isPinching) {
        const currentDistance = getTouchDistance(e);
        const scaleFactor = currentDistance / initialPinchDistance;
        const newScale = Math.min(3, Math.max(0.25, scale * scaleFactor));
        
        const center = getTouchCenter(e);
        const {left, top, width, height} = svg.getBoundingClientRect();
        const mx = (center.x - left) / width;
        const my = (center.y - top) / height;
        
        const vbW = 1600 / scale, vbH = 900 / scale; const nvW = 1600 / newScale, nvH = 900 / newScale;
        origin.x = origin.x + mx * vbW - mx * nvW; origin.y = origin.y + my * vbH - my * nvH;
        
        scale = newScale;
        initialPinchDistance = currentDistance;

        targetScale = scale;
        targetOrigin.x = origin.x;
        targetOrigin.y = origin.y;
        if (zoomAnimationId) {
            cancelAnimationFrame(zoomAnimationId);
            zoomAnimationId = null;
        }

        if (svg) svg.classList.add('is-transforming');
        updateViewBox();
        return;
    }
    
    if (e.touches.length === 1 && isTouchPanning) {
        const touch = e.touches[0];
        const dx = touch.clientX - last.x;
        const dy = touch.clientY - last.y;
        
        last.x = touch.clientX;
        last.y = touch.clientY;
        
        const vbW = 1600 / scale, vbH = 900 / scale;
        const scaleX = vbW / svg.clientWidth;
        const scaleY = vbH / svg.clientHeight;
        const panScale = (scaleX + scaleY) / 2;
        const px = dx * panScale;
        const py = dy * panScale;
        
        origin.x -= px;
        origin.y -= py;

        targetScale = scale;
        targetOrigin.x = origin.x;
        targetOrigin.y = origin.y;
        if (zoomAnimationId) {
            cancelAnimationFrame(zoomAnimationId);
            zoomAnimationId = null;
        }

        if (svg) svg.classList.add('is-transforming');
        updateViewBox();
    }
}, { passive: false });

document.addEventListener('touchstart', (e) => {
    if (!svg) return;
    const inOverlay = e.target && e.target.closest && e.target.closest('#overlay');
    if (inOverlay) {
        return;
    }

    touchInProgress = true;
    
    Array.from(e.touches).forEach(touch => {
        activeTouches.set(touch.identifier, { x: touch.clientX, y: touch.clientY });
    });

    if (e.touches.length === 2) {
        isPinching = true;
        isTouchPanning = false;
        initialPinchDistance = getTouchDistance(e);
        svg.classList.add('is-transforming');
        e.preventDefault();
        return;
    }
    
    if (e.touches.length === 1 && e.target === svg) {
        isTouchPanning = true;
        isPinching = false;
        last.x = e.touches[0].clientX;
        last.y = e.touches[0].clientY;
        svg.classList.add('is-transforming');
        e.preventDefault();
        return;
    }
    
    if (e.touches.length === 1 && !dragEnabled) {
        return;
    }
});

document.addEventListener('touchend', (e) => {
    if (!svg) return;
    const endedTouches = Array.from(e.changedTouches).map(t => t.identifier);
    endedTouches.forEach(id => activeTouches.delete(id));
    
    if (activeTouches.size === 0) {
        isTouchPanning = false;
        isPinching = false;
    } else if (activeTouches.size === 1) {
        if (!isPinching) {
            const touch = Array.from(activeTouches.values())[0];
            isTouchPanning = true;
            last.x = touch.x;
            last.y = touch.y;
        }
    }
    
    touchInProgress = false;
    if (activeTouches.size === 0 && !zoomAnimationId && svg) {
        svg.classList.remove('is-transforming');
    }
}, { passive: true });

/* ---------- Search ---------------- */
const searchBox = document.getElementById('searchBox');
const searchPrevBtn = document.getElementById('searchPrevBtn');
const searchNextBtn = document.getElementById('searchNextBtn');

let searchResults = [];
let currentResultIndex = -1;

let pageSearchStates = {
  chart: { query: '', results: [], currentIndex: -1 }
};
let activePage = 'chart';

function getVisibleSearchResults() {
  try {
    if (typeof filterByVisibility === 'function') {
      return filterByVisibility(searchResults);
    }
  } catch(_) {}
  return searchResults;
}

function updateHudForSearch() {
  try {
    if (!hud) return;
    const q = (searchBox && searchBox.value) ? searchBox.value.trim() : '';
    let hudText = '';
    if (q) {
      const vis = getVisibleSearchResults();
      hudText = `Results: ${vis.length}`;
    }
    hud.textContent = hudText;
    if (hudText) {
      try { hud.style.display = 'block'; } catch(_){}
    } else {
      try { hud.style.display = 'none'; } catch(_){}
    }
  } catch(_) {}
}

function updateSearchNavigationUI() {
  const vis = getVisibleSearchResults();
  if (searchPrevBtn && searchNextBtn) {
    const container = document.getElementById('navbarSearchContainer');
    if (vis.length > 1) {
      searchPrevBtn.style.display = 'block';
      searchNextBtn.style.display = 'block';
      if (container) container.classList.add('has-nav');
    } else {
      searchPrevBtn.style.display = 'none';
      searchNextBtn.style.display = 'none';
      if (container) container.classList.remove('has-nav');
    }
  }
}

function clearHighlight(){ document.querySelectorAll('g.node').forEach(n=> { n.classList.remove('highlight'); n.removeAttribute('filter'); }); }
function highlightNode(n){ clearHighlight(); const g = document.querySelector(`g.node[data-id="${n.ID}"]`); if(g) g.setAttribute('filter', 'url(#glowNode)'); }

if (searchBox) {
  searchBox.addEventListener('input', ()=>{
    const q = searchBox.value.trim().toLowerCase();
    if(!q){
      clearHighlight();
      searchResults = [];
      currentResultIndex = -1;
      updateSearchNavigationUI();
      updateHudForSearch();
      updateViewBox();
      return;
    }

    const pool = (typeof getVisibleData === 'function') ? getVisibleData() : data;
    searchResults = pool.filter(d =>
      (d.Name||'').toLowerCase().includes(q) ||
      (d.Appt||'').toLowerCase().includes(q)
    );

    const vis = getVisibleSearchResults();
    if(vis.length > 0){
      const first = vis[0];
      currentResultIndex = searchResults.findIndex(n => n && first && n.ID === first.ID);
      if (currentResultIndex < 0) currentResultIndex = 0;
      focusOnNode(searchResults[currentResultIndex]);
      highlightNode(searchResults[currentResultIndex]);
    } else {
      clearHighlight();
      currentResultIndex = -1;
      updateViewBox();
    }
    updateSearchNavigationUI();
    updateHudForSearch();
  });
}

if (searchPrevBtn) {
  searchPrevBtn.addEventListener('click', () => {
    const vis = getVisibleSearchResults();
    if (vis.length === 0) return;
    const cur = searchResults[currentResultIndex];
    let visIdx = cur ? vis.findIndex(n => n.ID === cur.ID) : -1;
    visIdx = (visIdx <= 0) ? (vis.length - 1) : (visIdx - 1);
    const nextNode = vis[visIdx];
    const idx = searchResults.findIndex(n => n.ID === nextNode.ID);
    currentResultIndex = (idx >= 0) ? idx : currentResultIndex;
    focusOnNode(nextNode);
    highlightNode(nextNode);
    updateHudForSearch();
  });
}

if (searchNextBtn) {
  searchNextBtn.addEventListener('click', () => {
    const vis = getVisibleSearchResults();
    if (vis.length === 0) return;
    const cur = searchResults[currentResultIndex];
    let visIdx = cur ? vis.findIndex(n => n.ID === cur.ID) : -1;
    visIdx = (visIdx < 0 || visIdx >= vis.length - 1) ? 0 : (visIdx + 1);
    const nextNode = vis[visIdx];
    const idx = searchResults.findIndex(n => n.ID === nextNode.ID);
    currentResultIndex = (idx >= 0) ? idx : currentResultIndex;
    focusOnNode(nextNode);
    highlightNode(nextNode);
    updateHudForSearch();
  });
}

function focusOnNode(n){
  const pos = positions.get(n); if(!pos) return;
  const vbW = 1600/scale, vbH = 900/scale;
  targetOrigin.x = pos.x - vbW/2 + (n._w||NODE_W_MIN)/2;
  targetOrigin.y = pos.y - vbH/2 + NODE_H/2;
  targetScale = scale;
  
  if (svg) svg.classList.add('is-transforming');
  if (!zoomAnimationId) {
      zoomAnimationId = requestAnimationFrame(smoothZoomLoop);
  }
}

/* ---------------- Drag Toggle Functionality ---------------- */
let dragEnabled = false;
const toggleDragBtn = document.getElementById('toggleDragBtn');

if (toggleDragBtn) {
  toggleDragBtn.classList.toggle('active', dragEnabled);
  toggleDragBtn.addEventListener('click', () => {
      dragEnabled = !dragEnabled;
      toggleDragBtn.classList.toggle('active', dragEnabled);
      
      const stageWrap = document.getElementById('stageWrap');
      if (stageWrap) stageWrap.classList.toggle('edit-mode', dragEnabled);
      if (svg) svg.classList.toggle('edit-mode', dragEnabled);
      
      document.querySelectorAll('.node').forEach(node => {
          node.style.cursor = dragEnabled ? 'grab' : 'pointer';
      });
      
      document.querySelectorAll('.node-content-link').forEach(link => {
          const parentNode = link.closest('.node');
          const nodeId = parentNode ? parentNode.getAttribute('data-id') : null;
          if (dragEnabled) {
              link.removeAttribute('href');
              link.removeAttributeNS('http://www.w3.org/1999/xlink', 'href');
              link.removeAttribute('target');
              link.style.cursor = 'grab';
          } else if (nodeId) {
              const url = `profile.html?id=${encodeURIComponent(nodeId)}`;
              link.setAttribute('href', url);
              link.setAttributeNS('http://www.w3.org/1999/xlink', 'xlink:href', url);
              link.setAttribute('target', '_blank');
              link.style.cursor = 'pointer';
          }
      });
      
      if (!dragEnabled && draggingNode) {
          resetDisplacedNodes();
          draggingNode = null;
          dragPreviewNode = null;
          dragStarted = false;
          gDragLayer.innerHTML = '';
      }
  });
}
let draggingNode = null, dragPreviewNode = null, dragStarted = false;
let nodeWasMoved = false;

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

let lastOverlayOpenTime = 0;
function safeOpenOverlay(node) {
  if (!node) return;
  const now = Date.now();
  if (now - lastOverlayOpenTime < 350) return;
  lastOverlayOpenTime = now;
  openOverlay(node);
}

/* ---------------- Node Click, ContextMenu, Touch & Mouse Handlers ---------------- */
let touchContextMenuFired = false;

function nodeClick(ev, node) {
  if (dragEnabled) {
    ev.preventDefault();
    ev.stopPropagation();
    return;
  }
  
  if (nodeWasMoved) {
    ev.preventDefault();
    ev.stopPropagation();
    nodeWasMoved = false;
    return;
  }
  
  // If native context menu just fired (e.g. from long press on touch device), don't trigger click overlay
  if (touchContextMenuFired) {
    ev.preventDefault();
    ev.stopPropagation();
    touchContextMenuFired = false;
    return;
  }
  
  // Allow native new tab on modifier clicks or middle click
  if (ev.button === 1 || ev.ctrlKey || ev.metaKey || ev.shiftKey) {
    return;
  }
  
  ev.preventDefault();
  ev.stopPropagation();
  safeOpenOverlay(node);
}

function nodeContextMenu(ev, node) {
  if (dragEnabled) {
    // In edit mode: right-click and long-press context menus are disabled to avoid confusion
    ev.preventDefault();
    ev.stopPropagation();
    return;
  }
  
  // In view mode:
  // Allow the native browser context menu on the <a href="..."> link (desktop right click and mobile long-press)!
  // Do NOT preventDefault! Do NOT open the profile directly!
  touchContextMenuFired = true;
  setTimeout(() => { touchContextMenuFired = false; }, 800);
  ev.stopPropagation();
}

function nodeTouchStart(ev, node) {
  nodeWasMoved = false;
  touchContextMenuFired = false;
  
  if (dragEnabled) {
    // In edit mode: right click and long press should NOT work! Only drag-and-drop works.
    ev.preventDefault();
    ev.stopPropagation();
    
    if (ev.touches.length !== 1) return;
    
    const touch = ev.touches[0];
    const startX = touch.clientX, startY = touch.clientY;
    let lastX = startX, lastY = startY;
    let isDragging = false;
    const tapThreshold = 5;
    
    function handleMove(moveEv) {
      if (moveEv.touches.length !== 1) return;
      const currentX = moveEv.touches[0].clientX;
      const currentY = moveEv.touches[0].clientY;
      const moveDist = Math.hypot(currentX - startX, currentY - startY);
      
      if (moveDist > tapThreshold) {
        nodeWasMoved = true;
        if (!isDragging) {
          isDragging = true;
          dragStarted = true;
          draggingNode = node;
          startDrag({ clientX: currentX, clientY: currentY, preventDefault: () => {} }, node);
        } else if (dragStarted && draggingNode) {
          doDrag({ clientX: currentX, clientY: currentY, preventDefault: () => {} });
        }
      }
      lastX = currentX;
      lastY = currentY;
      moveEv.preventDefault();
    }
    
    function handleEnd(endEv) {
      window.removeEventListener('touchmove', handleMove);
      window.removeEventListener('touchend', handleEnd);
      
      if (endEv.touches && endEv.touches.length > 0) return;
      
      if (dragStarted && draggingNode) {
        endDrag({ clientX: lastX, clientY: lastY, preventDefault: () => {} });
        dragStarted = false;
        draggingNode = null;
      }
    }
    
    window.addEventListener('touchmove', handleMove, { passive: false });
    window.addEventListener('touchend', handleEnd, { once: true });
    return;
  }
  
  // In view mode:
  // Quick tap -> nodeClick handles left click -> opens profile overlay
  // Finger drag -> pans chart
  // Long press -> native browser callout / context menu appears on the <a> link!
  if (ev.touches.length !== 1) return;
  
  const touch = ev.touches[0];
  const startX = touch.clientX, startY = touch.clientY;
  let lastX = startX, lastY = startY;
  let isPanning = false;
  let touchMoved = false;
  const tapThreshold = 8;
  
  function handleMove(moveEv) {
    if (moveEv.touches.length !== 1) return;
    const currentX = moveEv.touches[0].clientX;
    const currentY = moveEv.touches[0].clientY;
    const moveDist = Math.hypot(currentX - startX, currentY - startY);
    
    if (moveDist > tapThreshold) {
      touchMoved = true;
      nodeWasMoved = true;
      
      if (!isPanning) {
        isPanning = true;
        lastX = currentX;
        lastY = currentY;
      } else {
        const dx = currentX - lastX;
        const dy = currentY - lastY;
        const vbW = 1600 / scale, vbH = 900 / scale;
        const scaleX = vbW / svg.clientWidth;
        const scaleY = vbH / svg.clientHeight;
        const panScale = (scaleX + scaleY) / 2;
        origin.x -= dx * panScale;
        origin.y -= dy * panScale;
        
        targetOrigin.x = origin.x;
        targetOrigin.y = origin.y;
        targetScale = scale;
        if (zoomAnimationId) {
          cancelAnimationFrame(zoomAnimationId);
          zoomAnimationId = null;
        }
        updateViewBox();
      }
      lastX = currentX;
      lastY = currentY;
      moveEv.preventDefault();
    }
  }
  
  function handleEnd(endEv) {
    window.removeEventListener('touchmove', handleMove);
    window.removeEventListener('touchend', handleEnd);
  }
  
  window.addEventListener('touchmove', handleMove, { passive: false });
  window.addEventListener('touchend', handleEnd, { once: true });
}

function nodeMouseDown(ev, node) {
  nodeWasMoved = false;
  
  if (dragEnabled) {
    // In edit mode: right click or middle click should do nothing to avoid confusion
    if (ev.button !== 0) {
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }
    
    // Left click in edit mode: start dragging
    ev.preventDefault();
    ev.stopPropagation();
    
    const startX = ev.clientX, startY = ev.clientY;
    let hasMoved = false;
    const MOVE_THRESHOLD = 5;
    
    function handleMove(e) {
      const dx = e.clientX - startX, dy = e.clientY - startY;
      if (Math.hypot(dx, dy) > MOVE_THRESHOLD) {
        hasMoved = true;
        nodeWasMoved = true;
        
        if (!dragStarted) {
          dragStarted = true;
          draggingNode = node;
          startDrag(e, node);
        }
        
        if (dragStarted && draggingNode) {
          doDrag(e);
        }
      }
    }
    
    function handleUp(e) {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
      
      if (dragStarted && draggingNode) {
        endDrag(e);
        dragStarted = false;
        draggingNode = null;
      }
      draggingNode = null;
    }
    
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp, { once: true });
    return;
  }
  
  // VIEW MODE (!dragEnabled):
  // "in orgchart view mode, right clicking on a card, opens the profile linked with that card directly, 
  //  not allowing user to open the profile in new tab. allow the right click. it should not open the profile. 
  //  only left click should open the profile."
  if (ev.button !== 0) {
    // Right click (button 2) or middle click (button 1):
    // DO NOT preventDefault! Allow the native browser context menu / new tab action on the link!
    // DO NOT open profile!
    return;
  }
  
  // Left click (button 0): Prepare for pan if dragged, or click if released without move
  ev.preventDefault();
  ev.stopPropagation();
  
  const startX = ev.clientX, startY = ev.clientY;
  let hasMoved = false;
  const MOVE_THRESHOLD = 5;
  
  function handleMove(e) {
    const dx = e.clientX - startX, dy = e.clientY - startY;
    if (Math.hypot(dx, dy) > MOVE_THRESHOLD) {
      hasMoved = true;
      nodeWasMoved = true;
      
      const vbW = 1600 / scale, vbH = 900 / scale;
      const scaleX = vbW / svg.clientWidth;
      const scaleY = vbH / svg.clientHeight;
      const panScale = (scaleX + scaleY) / 2;
      const px = (e.movementX || 0) * panScale;
      const py = (e.movementY || 0) * panScale;
      origin.x -= px;
      origin.y -= py;
      updateViewBox();
    }
  }
  
  function handleUp(e) {
    window.removeEventListener('mousemove', handleMove);
    window.removeEventListener('mouseup', handleUp);
    
    if (!hasMoved && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      safeOpenOverlay(node);
    }
  }
  
  window.addEventListener('mousemove', handleMove);
  window.addEventListener('mouseup', handleUp, { once: true });
}

/* ---------------- Drag Preview & Interactive Drop Slot ---------------- */
let currentDropPlan = null;
const displacedNodesMap = new Map();
const displacedLinksSet = new Set();
const modifiedBusBarsMap = new Map();
let shadowSlotGroup = null;

function restoreModifiedBusBars() {
  if (modifiedBusBarsMap.size > 0) {
    modifiedBusBarsMap.forEach((origD, busBarEl) => {
      if (busBarEl) {
        busBarEl.setAttribute('d', origD);
        busBarEl.style.transform = '';
      }
    });
    modifiedBusBarsMap.clear();
  }
}

function resetDisplacedNodes() {
  if (displacedNodesMap.size > 0) {
    displacedNodesMap.forEach((el) => {
      if (el) el.style.transform = '';
    });
    displacedNodesMap.clear();
  }
  if (displacedLinksSet.size > 0) {
    displacedLinksSet.forEach((linkEl) => {
      if (linkEl) linkEl.style.transform = '';
    });
    displacedLinksSet.clear();
  }
  restoreModifiedBusBars();
}

function collectSubtreeNodes(rootNode) {
  const result = [];
  function visit(n) {
    if (!n) return;
    result.push(n);
    (n._children || []).forEach(visit);
    (n._staff || []).forEach(visit);
  }
  visit(rootNode);
  return result;
}

function getManagerBusY(mgr, targetY) {
  const p = positions.get(mgr);
  if (!p) return Math.round(targetY - V_GAP / 2);
  const managerBottomY = p.y + NODE_H;
  const visibleStaff = (mgr._staff || []).filter(st => positions.has(st));
  if (visibleStaff.length > 0) {
    const staffYs = visibleStaff.map(st => positions.get(st).y);
    const lastStaffY = Math.max(...staffYs);
    const staffBlockBottom = lastStaffY + NODE_H;
    const BUS_CHILD_GAP = Math.min(20, V_GAP / 3) * 1.5;
    return Math.round(staffBlockBottom + V_GAP - BUS_CHILD_GAP);
  } else {
    let busY = Math.round(managerBottomY + (targetY - managerBottomY) * NO_STAFF_BUS_RATIO);
    if (busY <= managerBottomY + 6 || busY >= targetY - 6) {
      busY = Math.round(managerBottomY + (targetY - managerBottomY) / 2);
    }
    return busY;
  }
}

function computeDropPlan(vx, vy, clientX, clientY) {
  if (!draggingNode) return null;
  const dragNodeWidth = draggingNode._w || NODE_W_MIN;

  // Helper: check if children of mgr form a single vertical column
  function isVerticalColumn(mgr) {
    const children = (mgr._children || []).filter(c => c.ID !== draggingNode.ID && !isHiddenByCollapse(c) && positions.has(c));
    if (children.length === 0) return false;
    const colCenterX = positions.get(children[0]).x + (children[0]._w || NODE_W_MIN) / 2;
    return children.every(ch => {
      const cx = positions.get(ch).x + (ch._w || NODE_W_MIN) / 2;
      return Math.abs(cx - colCenterX) <= 20;
    });
  }

  // STEP 1: Direct node hit via nodeAtClientXY
  const directHitNode = nodeAtClientXY(clientX, clientY);
  if (directHitNode && directHitNode.ID !== draggingNode.ID) {
    const isValid = !isAncestor(draggingNode, directHitNode);
    const hitPos = positions.get(directHitNode);
    const hitW = directHitNode._w || NODE_W_MIN;
    const hitCenterX = hitPos.x + hitW / 2;
    const hitBottomY = hitPos.y + NODE_H;

    const visibleChildren = (directHitNode._children || []).filter(c => c.ID !== draggingNode.ID && !isHiddenByCollapse(c) && positions.has(c));
    const nodeDisplacements = new Map();

    const isStaffHit = directHitNode.RelationType && (directHitNode.RelationType === 'personal' || directHitNode.RelationType === 'personalstaff' || directHitNode.RelationType === 'staff');
    if (isStaffHit) {
      if (directHitNode._staffChildrenExpanded && visibleChildren.length > 0) {
        // Staff undercommands are already expanded: append to the bottom of the column (or right of row)
        const onlyLeafSR = visibleChildren.every(c => (c._children || []).filter(g => positions.has(g) && !isHiddenByCollapse(g)).length === 0);
        if (onlyLeafSR) {
          const sorted = [...visibleChildren].sort((a, b) => (positions.get(a)?.y || 0) - (positions.get(b)?.y || 0));
          const lastChild = sorted[sorted.length - 1];
          const lastPos = positions.get(lastChild);
          const shiftY = NODE_H + V_GAP;
          const cmdNode = findCommanderWithStaffBlock(directHitNode);
          shiftCommanderMainChildren(cmdNode, nodeDisplacements, shiftY);
          return {
            type: 'on_node',
            targetManager: directHitNode,
            insertAfterNode: lastChild,
            relationType: 'undercommand',
            previewX: lastPos.x,
            previewY: lastPos.y + NODE_H + V_GAP,
            previewW: dragNodeWidth,
            nodeDisplacements: nodeDisplacements,
            isValid: isValid
          };
        } else {
          const sorted = [...visibleChildren].sort((a, b) => (positions.get(a)?.x || 0) - (positions.get(b)?.x || 0));
          const lastChild = sorted[sorted.length - 1];
          const lastPos = positions.get(lastChild);
          const lastW = lastChild._w || NODE_W_MIN;
          return {
            type: 'on_node',
            targetManager: directHitNode,
            insertAfterNode: lastChild,
            relationType: 'undercommand',
            previewX: lastPos.x + lastW + H_GAP,
            previewY: lastPos.y,
            previewW: dragNodeWidth,
            nodeDisplacements: nodeDisplacements,
            isValid: isValid
          };
        }
      } else {
        // Direct hit on a staff node with collapsed undercommands:
        // Place shadow slot directly to the right side of the staff node
        const STAFF_CHILD_X_GAP = 50;
        const previewX = hitPos.x + hitW + STAFF_CHILD_X_GAP;
        const previewY = hitPos.y;
        return {
          type: 'on_node',
          targetManager: directHitNode,
          insertAfterNode: null,
          relationType: 'undercommand',
          previewX: previewX,
          previewY: previewY,
          previewW: dragNodeWidth,
          nodeDisplacements: nodeDisplacements,
          isValid: isValid
        };
      }
    }

    if (visibleChildren.length === 0) {
      // Direct leaf hit: single subordinate centered directly below hitNode
      return {
        type: 'on_node',
        targetManager: directHitNode,
        insertAfterNode: null,
        relationType: 'undercommand',
        previewX: hitCenterX - dragNodeWidth / 2,
        previewY: hitBottomY + V_GAP,
        previewW: dragNodeWidth,
        nodeDisplacements: nodeDisplacements,
        isValid: isValid
      };
    } else {
      // Helper to compute right boundary of a placed subtree
      function getPlacedSubtreeRight(n) {
        let maxR = positions.get(n) ? (positions.get(n).x + (n._w || NODE_W_MIN)) : 0;
        const visit = (x) => {
          if (!x || !positions.has(x) || isHiddenByCollapse(x)) return;
          const p = positions.get(x);
          if (p) maxR = Math.max(maxR, p.x + (x._w || NODE_W_MIN));
          (x._children || []).forEach(visit);
          (x._staff || []).forEach(visit);
        };
        visit(n);
        return maxR;
      }

      // Check if children under directHitNode are (and will remain) a single vertical leaf stack.
      // In the org chart layout, a vertical column ONLY occurs when ALL children are leaf nodes (no subordinates of their own).
      const allChildrenAreLeaves = visibleChildren.every(ch => {
        const chKids = (ch._children || []).filter(c => c.ID !== draggingNode.ID && !isHiddenByCollapse(c) && positions.has(c));
        const chStaff = (ch._staff || []).filter(s => s.ID !== draggingNode.ID && !isHiddenByCollapse(s) && positions.has(s));
        return chKids.length === 0 && chStaff.length === 0;
      });
      const draggingHasSubordinates = (draggingNode._children || []).some(c => !isHiddenByCollapse(c)) ||
        (draggingNode._staff || []).some(s => !isHiddenByCollapse(s));

      const willBeVerticalLeafColumn = allChildrenAreLeaves && !draggingHasSubordinates && (visibleChildren.length === 1 || isVerticalColumn(directHitNode));

      if (willBeVerticalLeafColumn) {
        // Vertical leaf column under hitNode: append to the bottom of the column
        const sorted = [...visibleChildren].sort((a, b) => positions.get(a).y - positions.get(b).y);
        const lastChild = sorted[sorted.length - 1];
        const lastPos = positions.get(lastChild);
        const shiftY = NODE_H + V_GAP;
        const cmdNode = findCommanderWithStaffBlock(directHitNode);
        shiftCommanderMainChildren(cmdNode, nodeDisplacements, shiftY);
        return {
          type: 'on_node',
          targetManager: directHitNode,
          insertAfterNode: lastChild,
          relationType: 'undercommand',
          previewX: hitCenterX - dragNodeWidth / 2,
          previewY: lastPos.y + NODE_H + V_GAP,
          previewW: dragNodeWidth,
          nodeDisplacements: nodeDisplacements,
          isValid: isValid
        };
      } else {
        // Horizontal multi-branch children under directHitNode (e.g. CO 18 BIR, or Maj Jack with Capt Raj having subordinates)
        const sortedH = [...visibleChildren].sort((a, b) => positions.get(a).x - positions.get(b).x);
        const childrenRowY = positions.get(sortedH[0]).y;
        const shiftX = dragNodeWidth + H_GAP;

        // Determine horizontal insertion position based on vx
        let insertAfterNode = null;
        let slotX = positions.get(sortedH[0]).x;

        if (sortedH.length === 1) {
          // Single child that has subordinates (e.g. Capt Raj under Maj Jack):
          // Place beside the child on the right, or prepend on the left if dragged clearly to the left
          const singleChild = sortedH[0];
          const singlePos = positions.get(singleChild);
          if (vx < singlePos.x - 15) {
            insertAfterNode = null;
            slotX = singlePos.x;
            collectSubtreeNodes(singleChild).forEach(n => nodeDisplacements.set(n, { dx: shiftX, dy: 0 }));
          } else {
            insertAfterNode = singleChild;
            const subtreeRight = Math.max(singlePos.x + (singleChild._w || NODE_W_MIN), getPlacedSubtreeRight(singleChild));
            slotX = subtreeRight + H_GAP;
          }
        } else {
          let targetIdx = sortedH.length - 1; // default to right of last child
          for (let i = 0; i < sortedH.length - 1; i++) {
            const curPos = positions.get(sortedH[i]);
            const nextPos = positions.get(sortedH[i + 1]);
            const splitX = (curPos.x + (sortedH[i]._w || NODE_W_MIN) + nextPos.x) / 2;
            if (vx < splitX) {
              targetIdx = i;
              break;
            }
          }

          if (vx < (positions.get(sortedH[0]).x + (sortedH[0]._w || NODE_W_MIN) / 2)) {
            // Prepend before first child: push all children right
            insertAfterNode = null;
            slotX = positions.get(sortedH[0]).x;
            sortedH.forEach(ch => {
              collectSubtreeNodes(ch).forEach(n => nodeDisplacements.set(n, { dx: shiftX, dy: 0 }));
            });
          } else if (targetIdx < sortedH.length - 1) {
            // Insert between sortedH[targetIdx] and sortedH[targetIdx + 1] - Centered!
            insertAfterNode = sortedH[targetIdx];
            const leftNode = sortedH[targetIdx];
            const rightNode = sortedH[targetIdx + 1];
            const leftRightEdge = positions.get(leftNode).x + (leftNode._w || NODE_W_MIN);
            const newRightLeftEdge = positions.get(rightNode).x + shiftX;
            slotX = Math.round((leftRightEdge + newRightLeftEdge - dragNodeWidth) / 2);
            for (let i = targetIdx + 1; i < sortedH.length; i++) {
              collectSubtreeNodes(sortedH[i]).forEach(n => nodeDisplacements.set(n, { dx: shiftX, dy: 0 }));
            }
          } else {
            // Append after last child: no nodes displaced, slot is on the right
            insertAfterNode = sortedH[sortedH.length - 1];
            const lastP = positions.get(insertAfterNode);
            const lastSubtreeRight = Math.max(lastP.x + (insertAfterNode._w || NODE_W_MIN), getPlacedSubtreeRight(insertAfterNode));
            slotX = lastSubtreeRight + H_GAP;
          }
        }

        return {
          type: 'on_node',
          targetManager: directHitNode,
          insertAfterNode: insertAfterNode,
          relationType: 'undercommand',
          previewX: slotX,
          previewY: childrenRowY,
          previewW: dragNodeWidth,
          nodeDisplacements: nodeDisplacements,
          isValid: isValid
        };
      }
    }
  }

  // STEP 2: Check manager staff column for IN-BETWEEN or APPEND/PREPEND staff insertion
  for (const mgr of data) {
    if (isHiddenByCollapse(mgr) || !positions.has(mgr)) continue;
    const visibleStaff = (mgr._staff || []).filter(st =>
      st.ID !== draggingNode.ID &&
      !isHiddenByCollapse(st) &&
      positions.has(st)
    );

    if (visibleStaff.length === 0 || !mgr._staffVisible) continue;

    const mgrPos = positions.get(mgr);
    const mgrCenterX = mgrPos.x + (mgr._w || NODE_W_MIN) / 2;
    const STAFF_X_OFFSET = 40;
    const staffX = Math.round(mgrCenterX + STAFF_X_OFFSET);
    const sortedStaff = [...visibleStaff].sort((a, b) => positions.get(a).y - positions.get(b).y);
    const maxStaffW = Math.max(...sortedStaff.map(s => s._w || NODE_W_MIN));
    const firstStaffTop = positions.get(sortedStaff[0]).y;
    const lastStaffBottom = positions.get(sortedStaff[sortedStaff.length - 1]).y + NODE_H;

    const shiftY = NODE_H + STAFF_V_GAP;
    const isStaffPlanActive = currentDropPlan &&
      currentDropPlan.type === 'between_staff' &&
      currentDropPlan.targetManager === mgr;
    const effLastStaffBottom = isStaffPlanActive ? (lastStaffBottom + shiftY) : lastStaffBottom;

    const maxStaffDropBottom = effLastStaffBottom + NODE_H + STAFF_V_GAP + 30;
    // Check if cursor (vx, vy) is within this manager's staff column zone
    if (vx >= staffX - 35 && vx <= staffX + maxStaffW + 45 && vy >= firstStaffTop - 25 && vy <= maxStaffDropBottom) {
      // If cursor is directly over any staff card (using displaced visual position), let it drop ON that staff card
      const isOverStaffCard = sortedStaff.some(st => {
        const sp = positions.get(st);
        if (!sp) return false;
        const sw = st._w || NODE_W_MIN;
        const disp = (currentDropPlan && currentDropPlan.nodeDisplacements) ? currentDropPlan.nodeDisplacements.get(st) : null;
        const curY = sp.y + (disp ? disp.dy : 0);
        const curX = sp.x + (disp ? disp.dx : 0);
        return vx >= curX && vx <= curX + sw && vy >= curY && vy <= curY + NODE_H;
      });
      if (isOverStaffCard) continue;

      let insertAfterStaff = null;
      let slotY = firstStaffTop;
      let targetStaffIdx = -1;

      if (vy < positions.get(sortedStaff[0]).y + NODE_H / 2) {
        // Prepend before first staff
        insertAfterStaff = null;
        slotY = firstStaffTop;
        targetStaffIdx = -1;
      } else {
        // Default to append after last staff member if below all card midpoints
        targetStaffIdx = sortedStaff.length - 1;
        insertAfterStaff = sortedStaff[sortedStaff.length - 1];
        slotY = positions.get(insertAfterStaff).y + NODE_H + STAFF_V_GAP;

        for (let i = 0; i < sortedStaff.length - 1; i++) {
          const nextMidY = positions.get(sortedStaff[i + 1]).y + NODE_H / 2;
          if (vy < nextMidY) {
            insertAfterStaff = sortedStaff[i];
            slotY = positions.get(sortedStaff[i]).y + NODE_H + STAFF_V_GAP;
            targetStaffIdx = i;
            break;
          }
        }
      }

      const nodeDisplacements = new Map();
      // Staff members below insertion point shift down by shiftY
      for (let j = targetStaffIdx + 1; j < sortedStaff.length; j++) {
        collectSubtreeNodes(sortedStaff[j]).forEach(n => nodeDisplacements.set(n, { dx: 0, dy: shiftY }));
      }
      // Undercommands of this manager (and their subtrees) shift down by shiftY
      (mgr._children || []).forEach(ch => {
        if (positions.has(ch) && ch.ID !== draggingNode.ID) {
          collectSubtreeNodes(ch).forEach(n => nodeDisplacements.set(n, { dx: 0, dy: shiftY }));
        }
      });

      const isValid = mgr.ID !== draggingNode.ID && !isAncestor(draggingNode, mgr);
      return {
        type: 'between_staff',
        targetManager: mgr,
        insertAfterNode: insertAfterStaff,
        relationType: 'staff',
        previewX: staffX,
        previewY: slotY,
        previewW: dragNodeWidth,
        nodeDisplacements: nodeDisplacements,
        isValid: isValid
      };
    }
  }

  // STEP 3: Check all vertical undercommand columns for IN-BETWEEN insertion (e.g. Mech Pl comd)
  for (const mgr of data) {
    if (isHiddenByCollapse(mgr) || !positions.has(mgr)) continue;
    const mgrPos = positions.get(mgr);
    if (!mgrPos) continue;

    const visibleChildren = (mgr._children || []).filter(ch =>
      ch.ID !== draggingNode.ID &&
      !isHiddenByCollapse(ch) &&
      positions.has(ch)
    );

    if (visibleChildren.length < 1) continue;
    if (!isVerticalColumn(mgr)) continue;

    const sorted = [...visibleChildren].sort((a, b) => positions.get(a).y - positions.get(b).y);
    const firstPos = positions.get(sorted[0]);
    const colCenterX = firstPos.x + (sorted[0]._w || NODE_W_MIN) / 2;
    const colWidth = Math.max(...sorted.map(c => c._w || NODE_W_MIN));

    if (Math.abs(vx - colCenterX) <= (colWidth / 2 + 35)) {
      const mgrCenterX = mgrPos.x + (mgr._w || NODE_W_MIN) / 2;
      const isMgrDirectlyAbove = Math.abs(mgrCenterX - colCenterX) <= 25;
      const mgrBottom = mgrPos.y + NODE_H;
      const firstTop = positions.get(sorted[0]).y;
      const shiftY = NODE_H + V_GAP;

      // In gap between Commander and First Child
      const isPrependActive = currentDropPlan &&
        currentDropPlan.type === 'between_nodes' &&
        currentDropPlan.targetManager === mgr &&
        currentDropPlan.insertAfterNode === null;
      const effFirstTop = isPrependActive ? (firstTop + shiftY) : firstTop;

      if ((isMgrDirectlyAbove ? (vy > mgrBottom + 5) : (vy > firstTop - 45)) && vy < effFirstTop + 20) {
        const isValid = mgr.ID !== draggingNode.ID && !isAncestor(draggingNode, mgr);
        const nodeDisplacements = new Map();
        sorted.forEach(ch => {
          collectSubtreeNodes(ch).forEach(n => nodeDisplacements.set(n, { dx: 0, dy: shiftY }));
        });
        const cmdNode = findCommanderWithStaffBlock(mgr);
        shiftCommanderMainChildren(cmdNode, nodeDisplacements, shiftY);
        return {
          type: 'between_nodes',
          targetManager: mgr,
          insertAfterNode: null,
          relationType: 'undercommand',
          previewX: colCenterX - dragNodeWidth / 2,
          previewY: firstTop,
          previewW: dragNodeWidth,
          prevY: isMgrDirectlyAbove ? mgrBottom : positions.get(mgr).y + NODE_H / 2,
          nodeDisplacements: nodeDisplacements,
          isValid: isValid
        };
      }

      // In gap between child[i] and child[i+1]
      for (let i = 0; i < sorted.length - 1; i++) {
        const cPos = positions.get(sorted[i]);
        const nextPos = positions.get(sorted[i + 1]);
        const cBottom = cPos.y + NODE_H;
        const nextTop = nextPos.y;

        const isSlotActive = currentDropPlan &&
          currentDropPlan.type === 'between_nodes' &&
          currentDropPlan.targetManager === mgr &&
          currentDropPlan.insertAfterNode === sorted[i];
        const effNextTop = isSlotActive ? (nextTop + shiftY) : (nextPos.y + NODE_H / 2);

        if (vy > cBottom - 20 && vy < effNextTop + 10) {
          const isValid = mgr.ID !== draggingNode.ID && !isAncestor(draggingNode, mgr);
          const nodeDisplacements = new Map();
          for (let j = i + 1; j < sorted.length; j++) {
            collectSubtreeNodes(sorted[j]).forEach(n => nodeDisplacements.set(n, { dx: 0, dy: shiftY }));
          }
          const cmdNode = findCommanderWithStaffBlock(mgr);
          shiftCommanderMainChildren(cmdNode, nodeDisplacements, shiftY);
          return {
            type: 'between_nodes',
            targetManager: mgr,
            insertAfterNode: sorted[i],
            relationType: 'undercommand',
            previewX: colCenterX - dragNodeWidth / 2,
            previewY: cBottom + V_GAP,
            previewW: dragNodeWidth,
            prevY: cBottom,
            nodeDisplacements: nodeDisplacements,
            isValid: isValid
          };
        }
      }

      // In gap below last child in column (append)
      const lastChild = sorted[sorted.length - 1];
      const lastPos = positions.get(lastChild);
      const lastBottom = lastPos.y + NODE_H;
      const isAppendActive = currentDropPlan &&
        currentDropPlan.type === 'between_nodes' &&
        currentDropPlan.targetManager === mgr &&
        currentDropPlan.insertAfterNode === lastChild;
      const effLastBottom = isAppendActive ? (lastBottom + shiftY) : lastBottom;
      const maxColDropBottom = effLastBottom + NODE_H + V_GAP + 30;
      if (vy >= lastBottom - 20 && vy <= maxColDropBottom) {
        const isValid = mgr.ID !== draggingNode.ID && !isAncestor(draggingNode, mgr);
        const nodeDisplacements = new Map();
        const cmdNode = findCommanderWithStaffBlock(mgr);
        shiftCommanderMainChildren(cmdNode, nodeDisplacements, shiftY);
        return {
          type: 'between_nodes',
          targetManager: mgr,
          insertAfterNode: lastChild,
          relationType: 'undercommand',
          previewX: colCenterX - dragNodeWidth / 2,
          previewY: lastBottom + V_GAP,
          previewW: dragNodeWidth,
          prevY: lastBottom,
          nodeDisplacements: nodeDisplacements,
          isValid: isValid
        };
      }
    }
  }

  // STEP 4: Check horizontal gap between sibling children under managers with horizontal layouts
  for (const mgr of data) {
    if (isHiddenByCollapse(mgr) || !positions.has(mgr)) continue;
    const visibleChildren = (mgr._children || []).filter(ch =>
      ch.ID !== draggingNode.ID &&
      !isHiddenByCollapse(ch) &&
      positions.has(ch)
    );

    if (visibleChildren.length < 2) continue;
    if (isVerticalColumn(mgr)) continue;

    const sortedH = [...visibleChildren].sort((a, b) => positions.get(a).x - positions.get(b).x);
    const firstY = positions.get(sortedH[0]).y;
    const shiftX = dragNodeWidth + H_GAP;

    if (vy >= firstY - 20 && vy <= firstY + NODE_H + 25) {
      // 1. Check gap before first child
      const firstLeftEdge = positions.get(sortedH[0]).x;
      const isPrependActive = currentDropPlan &&
        (currentDropPlan.type === 'on_node' || currentDropPlan.type === 'between_nodes') &&
        currentDropPlan.targetManager === mgr &&
        currentDropPlan.insertAfterNode === null;
      const effFirstEdge = isPrependActive ? (firstLeftEdge + shiftX) : firstLeftEdge;
      if (vx >= firstLeftEdge - 45 && vx <= effFirstEdge - 15) {
        const isValid = mgr.ID !== draggingNode.ID && !isAncestor(draggingNode, mgr);
        const nodeDisplacements = new Map();
        sortedH.forEach(ch => {
          collectSubtreeNodes(ch).forEach(n => nodeDisplacements.set(n, { dx: shiftX, dy: 0 }));
        });
        return {
          type: 'on_node',
          targetManager: mgr,
          insertAfterNode: null,
          relationType: 'undercommand',
          previewX: firstLeftEdge,
          previewY: firstY,
          previewW: dragNodeWidth,
          nodeDisplacements: nodeDisplacements,
          isValid: isValid
        };
      }

      // 2. Check in-between sibling gaps
      for (let i = 0; i < sortedH.length - 1; i++) {
        const leftNode = sortedH[i];
        const rightNode = sortedH[i + 1];
        const leftRightEdge = positions.get(leftNode).x + (leftNode._w || NODE_W_MIN);
        const rightLeftEdge = positions.get(rightNode).x;

        // If this slot is currently active, rightNode and downstream siblings are displaced by shiftX
        const isSlotActive = currentDropPlan &&
          (currentDropPlan.type === 'on_node' || currentDropPlan.type === 'between_nodes') &&
          currentDropPlan.targetManager === mgr &&
          currentDropPlan.insertAfterNode === leftNode;

        const effRightEdge = isSlotActive ? (rightLeftEdge + shiftX) : rightLeftEdge;

        if (vx >= leftRightEdge - 20 && vx <= effRightEdge + 20) {
          const isValid = mgr.ID !== draggingNode.ID && !isAncestor(draggingNode, mgr);
          const nodeDisplacements = new Map();
          for (let j = i + 1; j < sortedH.length; j++) {
            collectSubtreeNodes(sortedH[j]).forEach(n => nodeDisplacements.set(n, { dx: shiftX, dy: 0 }));
          }
          // Center the shadow slot between leftNode and the displaced rightNode
          const newRightLeftEdge = rightLeftEdge + shiftX;
          const centeredSlotX = Math.round((leftRightEdge + newRightLeftEdge - dragNodeWidth) / 2);
          return {
            type: 'on_node',
            targetManager: mgr,
            insertAfterNode: leftNode,
            relationType: 'undercommand',
            previewX: centeredSlotX,
            previewY: firstY,
            previewW: dragNodeWidth,
            nodeDisplacements: nodeDisplacements,
            isValid: isValid
          };
        }
      }

      // 3. Check gap after last child
      const lastChild = sortedH[sortedH.length - 1];
      const lastRightEdge = positions.get(lastChild).x + (lastChild._w || NODE_W_MIN);
      if (vx >= lastRightEdge + 10 && vx <= lastRightEdge + dragNodeWidth + 40) {
        const isValid = mgr.ID !== draggingNode.ID && !isAncestor(draggingNode, mgr);
        return {
          type: 'on_node',
          targetManager: mgr,
          insertAfterNode: lastChild,
          relationType: 'undercommand',
          previewX: lastRightEdge + H_GAP,
          previewY: firstY,
          previewW: dragNodeWidth,
          nodeDisplacements: new Map(),
          isValid: isValid
        };
      }
    }
  }

  // STEP 5: Subordinate drop zone directly below ANY leaf node (e.g. SWO Moazzem)
  let bestCandidate = null;
  let bestDist = Infinity;

  for (const n of data) {
    if (n.ID === draggingNode.ID || isHiddenByCollapse(n) || !positions.has(n)) continue;
    const nPos = positions.get(n);
    const nW = n._w || NODE_W_MIN;
    const nCenterX = nPos.x + nW / 2;
    const nBottom = nPos.y + NODE_H;

    const dx = Math.abs(vx - nCenterX);
    if (dx > (nW / 2 + 35)) continue;

    if (vy >= nBottom - 5 && vy <= nBottom + NODE_H + 30) {
      const visChildren = (n._children || []).filter(c => c.ID !== draggingNode.ID && !isHiddenByCollapse(c) && positions.has(c));
      if (visChildren.length === 0) {
        const dist = Math.hypot(vx - nCenterX, vy - (nBottom + V_GAP));
        if (dist < bestDist) {
          bestDist = dist;
          bestCandidate = n;
        }
      }
    }
  }

  if (bestCandidate) {
    const candPos = positions.get(bestCandidate);
    const candCenterX = candPos.x + (bestCandidate._w || NODE_W_MIN) / 2;
    const treeCommander = bestCandidate.ManagerID ? nodesById.get(bestCandidate.ManagerID) : null;

    if (treeCommander) {
      const isStaffCandidate = bestCandidate.RelationType &&
        (bestCandidate.RelationType === 'personal' || bestCandidate.RelationType === 'personalstaff' || bestCandidate.RelationType === 'staff');
      const isTreeUndercommand = isVerticalColumn(treeCommander);

      if (isStaffCandidate || isTreeUndercommand) {
        const isValid = treeCommander.ID !== draggingNode.ID && !isAncestor(draggingNode, treeCommander);
        const nodeDisplacements = new Map();
        const shiftY = isStaffCandidate ? (NODE_H + STAFF_V_GAP) : (NODE_H + V_GAP);

        if (isStaffCandidate) {
          (treeCommander._children || []).forEach(ch => {
            if (positions.has(ch) && ch.ID !== draggingNode.ID) {
              collectSubtreeNodes(ch).forEach(n => nodeDisplacements.set(n, { dx: 0, dy: shiftY }));
            }
          });
          return {
            type: 'between_staff',
            targetManager: treeCommander,
            insertAfterNode: bestCandidate,
            relationType: 'staff',
            previewX: candPos.x,
            previewY: candPos.y + NODE_H + STAFF_V_GAP,
            previewW: dragNodeWidth,
            nodeDisplacements: nodeDisplacements,
            isValid: isValid
          };
        } else {
          const cmdNode = findCommanderWithStaffBlock(treeCommander);
          shiftCommanderMainChildren(cmdNode, nodeDisplacements, shiftY);
          return {
            type: 'between_nodes',
            targetManager: treeCommander,
            insertAfterNode: bestCandidate,
            relationType: 'undercommand',
            previewX: candCenterX - dragNodeWidth / 2,
            previewY: candPos.y + NODE_H + V_GAP,
            previewW: dragNodeWidth,
            prevY: candPos.y + NODE_H,
            nodeDisplacements: nodeDisplacements,
            isValid: isValid
          };
        }
      }
    }

    const isValid = !isAncestor(draggingNode, bestCandidate);
    return {
      type: 'on_node',
      targetManager: bestCandidate,
      insertAfterNode: null,
      relationType: 'undercommand',
      previewX: candCenterX - dragNodeWidth / 2, // Centered directly under candidate
      previewY: candPos.y + NODE_H + V_GAP,
      previewW: dragNodeWidth,
      nodeDisplacements: new Map(),
      isValid: isValid
    };
  }

  return { type: 'none' };
}

function applyDropPlan(plan) {
  const newDisplacements = (plan && plan.nodeDisplacements) || new Map();
  const currentDisplacedNodeIds = new Set();
  newDisplacements.forEach((_, node) => currentDisplacedNodeIds.add(node.ID));

  const currentTargetMgr = plan && plan.targetManager;
  const commanderToElongate = (plan && plan.type === 'between_staff')
    ? currentTargetMgr
    : (currentTargetMgr ? findCommanderWithStaffBlock(currentTargetMgr) : null);
  const commanderShiftY = (plan && plan.type === 'between_staff')
    ? (NODE_H + STAFF_V_GAP)
    : (NODE_H + V_GAP);

  // 1. Remove displacement transform from nodes no longer displaced
  displacedNodesMap.forEach((el, node) => {
    if (!newDisplacements.has(node)) {
      if (el) el.style.transform = '';
      displacedNodesMap.delete(node);
    }
  });

  // 2. Remove displacement transform from links no longer displaced
  displacedLinksSet.forEach(linkEl => {
    const mgrId = linkEl.getAttribute('data-mgr-id');
    const childId = linkEl.getAttribute('data-child-id');
    const isTargetMgrBus = (currentTargetMgr && mgrId === currentTargetMgr.ID && linkEl.classList.contains('bus-bar'));
    const isCommanderBus = (commanderToElongate && mgrId === commanderToElongate.ID && linkEl.classList.contains('bus-bar'));
    const isStillDisplaced = !isTargetMgrBus && !isCommanderBus && ((childId && currentDisplacedNodeIds.has(childId)) || (mgrId && currentDisplacedNodeIds.has(mgrId)));
    if (!isStillDisplaced) {
      linkEl.style.transform = '';
      displacedLinksSet.delete(linkEl);
    }
  });

  // 3. Add / update displacement transform on displaced nodes and their links
  newDisplacements.forEach(({ dx, dy }, node) => {
    const p = positions.get(node);
    if (!p) return;

    // Displace card
    let el = displacedNodesMap.get(node);
    if (!el) {
      el = document.querySelector(`g.node[data-id="${node.ID}"]`);
      if (el) displacedNodesMap.set(node, el);
    }
    if (el) {
      el.style.transform = `translate(${p.x + dx}px, ${p.y + dy}px)`;
    }

    // Displace incoming link to this child
    const childLinks = document.querySelectorAll(`path.link[data-child-id="${node.ID}"]`);
    childLinks.forEach(linkEl => {
      const isMgrDirectChild = plan && plan.type === 'between_staff' && currentTargetMgr &&
          linkEl.getAttribute('data-mgr-id') === currentTargetMgr.ID &&
          (currentTargetMgr._children || []).some(c => c.ID === node.ID);
      const hasBusBar = currentTargetMgr && !!document.querySelector(`path.link.bus-bar[data-mgr-id="${currentTargetMgr.ID}"]`);
      if (isMgrDirectChild && !hasBusBar) {
        return;
      }
      linkEl.style.transform = `translate(${dx}px, ${dy}px)`;
      displacedLinksSet.add(linkEl);
    });

    // Displace outgoing link from this manager to subordinates in its subtree
    // Translate all subtree links (including its internal bus-bars), but exclude targetManager's own bus-bar!
    const mgrLinks = document.querySelectorAll(`path.link[data-mgr-id="${node.ID}"]`);
    mgrLinks.forEach(linkEl => {
      if (currentTargetMgr && linkEl.getAttribute('data-mgr-id') === currentTargetMgr.ID && linkEl.classList.contains('bus-bar')) {
        return;
      }
      if (commanderToElongate && linkEl.getAttribute('data-mgr-id') === commanderToElongate.ID && linkEl.classList.contains('bus-bar')) {
        return;
      }
      linkEl.style.transform = `translate(${dx}px, ${dy}px)`;
      displacedLinksSet.add(linkEl);
    });
  });

  // 4. Extend commander's horizontal bus-bar dynamically across all children & shadow slot / staff undercommands
  if (commanderToElongate) {
    const busBar = document.querySelector(`path.link.bus-bar[data-mgr-id="${commanderToElongate.ID}"]`);
    if (busBar) {
      busBar.style.transform = `translate(0px, ${commanderShiftY}px)`;
      displacedLinksSet.add(busBar);
    }
    const stem = document.querySelector(`path.link[data-mgr-id="${commanderToElongate.ID}"]:not(.bus-bar):not([data-child-id])`);
    if (stem) {
      if (!modifiedBusBarsMap.has(stem)) {
        modifiedBusBarsMap.set(stem, stem.getAttribute('d'));
      }
      const origD = modifiedBusBarsMap.get(stem);
      const match = origD.match(/M\s+([-\d.]+)\s+([-\d.]+)\s+L\s+([-\d.]+)\s+([-\d.]+)/);
      if (match) {
        stem.setAttribute('d', `M ${match[1]} ${match[2]} L ${match[3]} ${parseFloat(match[4]) + commanderShiftY}`);
      }
    }

    // Direct incoming links from currentTargetMgr to its children ONLY when there is NO bus-bar (e.g. single child in between_staff)
    if (plan && plan.type === 'between_staff' && !busBar) {
      const sortedStaff = (currentTargetMgr._staff || []).filter(s => positions.has(s) && !isHiddenByCollapse(s))
        .sort((a, b) => (positions.get(a)?.y || 0) - (positions.get(b)?.y || 0));
      const isLastStaffSlot = (sortedStaff.length > 0 && plan.insertAfterNode === sortedStaff[sortedStaff.length - 1]);
      const slotMidY = Math.round(plan.previewY + NODE_H / 2);

      let staffColumnBottom;
      if (isLastStaffSlot) {
        staffColumnBottom = slotMidY;
      } else if (sortedStaff.length > 0) {
        const lastStaff = sortedStaff[sortedStaff.length - 1];
        staffColumnBottom = Math.round((positions.get(lastStaff)?.y || 0) + NODE_H / 2 + commanderShiftY);
      } else {
        staffColumnBottom = slotMidY;
      }

      const mgrPos = positions.get(currentTargetMgr);
      const mgrCenterX = Math.round((mgrPos?.x || 0) + (currentTargetMgr._w || NODE_W_MIN) / 2);

      (currentTargetMgr._children || []).forEach(ch => {
        if (!positions.has(ch) || isHiddenByCollapse(ch)) return;
        const chLinks = document.querySelectorAll(`path.link[data-mgr-id="${currentTargetMgr.ID}"][data-child-id="${ch.ID}"]`);
        chLinks.forEach(chLink => {
          if (!modifiedBusBarsMap.has(chLink)) {
            modifiedBusBarsMap.set(chLink, chLink.getAttribute('d'));
          }
          const chPos = positions.get(ch);
          const chY = Math.round(chPos.y + commanderShiftY);
          const chCenterX = Math.round(chPos.x + (ch._w || NODE_W_MIN) / 2);

          let newD = '';
          if (Math.abs(chCenterX - mgrCenterX) <= 1) {
            newD = `M ${mgrCenterX} ${staffColumnBottom} L ${mgrCenterX} ${chY}`;
          } else {
            const midY = Math.round(staffColumnBottom + (chY - staffColumnBottom) / 2);
            newD = `M ${mgrCenterX} ${staffColumnBottom} L ${mgrCenterX} ${midY} L ${chCenterX} ${midY} L ${chCenterX} ${chY}`;
          }
          chLink.setAttribute('d', newD);
          chLink.style.transform = '';
        });
      });
    }
  }

  // Cleanup modified bus-bars / stems that are no longer active
  modifiedBusBarsMap.forEach((origD, el) => {
    const elMgrId = el.getAttribute('data-mgr-id');
    const isBus = el.classList.contains('bus-bar');
    const isCurrentStem = commanderToElongate && elMgrId === commanderToElongate.ID && !isBus;
    const isCurrentBus = currentTargetMgr && elMgrId === currentTargetMgr.ID && isBus;
    if (!isCurrentStem && !isCurrentBus) {
      el.setAttribute('d', origD);
      el.style.transform = '';
      modifiedBusBarsMap.delete(el);
    }
  });

  // Dynamic horizontal bus-bar widening for managers with horizontal layouts
  if (currentTargetMgr && (!commanderToElongate || plan.type !== 'between_staff')) {
    const busBar = document.querySelector(`path.link.bus-bar[data-mgr-id="${currentTargetMgr.ID}"]`);
    if (busBar) {
      if (!modifiedBusBarsMap.has(busBar)) {
        modifiedBusBarsMap.set(busBar, busBar.getAttribute('d'));
      }
      const origD = modifiedBusBarsMap.get(busBar);
      const match = origD.match(/M\s+([-\d.]+)\s+([-\d.]+)\s+L\s+([-\d.]+)\s+([-\d.]+)/);
      if (match) {
        const busY = parseFloat(match[2]);
        const origMinX = parseFloat(match[1]);
        const origMaxX = parseFloat(match[3]);

        const mgrPos = positions.get(currentTargetMgr);
        const mgrCenterX = mgrPos ? Math.round(mgrPos.x + (currentTargetMgr._w || NODE_W_MIN) / 2) : origMinX;

        const xList = [mgrCenterX, origMinX, origMaxX];

        if (plan.previewX != null) {
          const slotW = plan.previewW || (draggingNode && draggingNode._w) || NODE_W_MIN;
          const slotCenterX = Math.round(plan.previewX + slotW / 2);
          xList.push(slotCenterX);
        }

        (currentTargetMgr._children || []).forEach(ch => {
          if (positions.has(ch) && !isHiddenByCollapse(ch) && ch.ID !== draggingNode?.ID) {
            const chPos = positions.get(ch);
            if (chPos) {
              const disp = newDisplacements.get(ch) || { dx: 0, dy: 0 };
              const chCenterX = Math.round(chPos.x + disp.dx + (ch._w || NODE_W_MIN) / 2);
              xList.push(chCenterX);
            }
          }
        });

        const newMinX = Math.round(Math.min(...xList));
        const newMaxX = Math.round(Math.max(...xList));
        busBar.setAttribute('d', `M ${newMinX} ${busY} L ${newMaxX} ${busY}`);
      }
    }
  }

  // 5. Manage drag-over highlight on nodes
  document.querySelectorAll('g.node').forEach(g => g.classList.remove('drag-over'));
  if (plan && plan.type === 'on_node' && plan.targetManager && plan.isValid) {
    const targetG = document.querySelector(`g.node[data-id="${plan.targetManager.ID}"]`);
    if (targetG) targetG.classList.add('drag-over');
  }

  // 6. Render or update Shadow Slot
  renderShadowSlot(plan);
}

function renderShadowSlot(plan) {
  if (!plan || plan.type === 'none' || plan.previewX == null || plan.previewY == null) {
    if (shadowSlotGroup) {
      shadowSlotGroup.remove();
      shadowSlotGroup = null;
    }
    return;
  }

  if (!shadowSlotGroup || shadowSlotGroup.parentNode !== gDragLayer) {
    shadowSlotGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    shadowSlotGroup.setAttribute('class', 'drag-shadow-slot');
    if (dragPreviewNode && dragPreviewNode.parentNode === gDragLayer) {
      gDragLayer.insertBefore(shadowSlotGroup, dragPreviewNode);
    } else {
      gDragLayer.appendChild(shadowSlotGroup);
    }
  }

  shadowSlotGroup.innerHTML = '';
  shadowSlotGroup.classList.toggle('invalid', !plan.isValid);

  let x = Math.round(plan.previewX);
  const y = Math.round(plan.previewY);
  const w = Math.round(plan.previewW || (draggingNode && draggingNode._w) || NODE_W_MIN);
  const h = NODE_H;

  // Determine whether this target connection is a single/vertical child vs multi-branch horizontal
  let isSingleOrVertical = false;
  if (plan.targetManager) {
    const targetChildren = (plan.targetManager._children || []).filter(c => c.ID !== draggingNode.ID && !isHiddenByCollapse(c) && positions.has(c));
    if (targetChildren.length === 0) {
      isSingleOrVertical = true;
    } else {
      const colCenterX = positions.get(targetChildren[0]).x + (targetChildren[0]._w || NODE_W_MIN) / 2;
      const isCol = targetChildren.every(ch => Math.abs(positions.get(ch).x + (ch._w || NODE_W_MIN) / 2 - colCenterX) <= 20);
      const mgrPos = positions.get(plan.targetManager);
      const mgrCenterX = mgrPos ? mgrPos.x + (plan.targetManager._w || NODE_W_MIN) / 2 : colCenterX;
      if (isCol && Math.abs(mgrCenterX - colCenterX) <= 25 && Math.abs((plan.previewX || 0) + w / 2 - colCenterX) <= 25) {
        isSingleOrVertical = true;
      }
    }
  }

  // Connecting preview link from manager or predecessor
  if (plan.type === 'between_staff' && plan.targetManager) {
    const mgrPos = positions.get(plan.targetManager);
    if (mgrPos) {
      const mgrCenterX = Math.round(mgrPos.x + (plan.targetManager._w || NODE_W_MIN) / 2);
      const mgrBottomY = Math.round(mgrPos.y + NODE_H);
      const slotMidY = Math.round(y + h / 2);
      const shiftY = NODE_H + STAFF_V_GAP;

      const isTop = (plan.insertAfterNode == null);
      const visibleStaff = (plan.targetManager._staff || []).filter(s => positions.has(s) && !isHiddenByCollapse(s));

      let spineEndY = slotMidY;
      if (isTop && visibleStaff.length > 0) {
        spineEndY = Math.max(slotMidY, mgrBottomY + shiftY);
      }

      const linkPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      linkPath.setAttribute('class', 'preview-link');
      linkPath.setAttribute('d', `M ${mgrCenterX} ${mgrBottomY} L ${mgrCenterX} ${spineEndY} M ${mgrCenterX} ${slotMidY} L ${x} ${slotMidY}`);
      shadowSlotGroup.appendChild(linkPath);
    }
  } else if (plan.type === 'between_nodes' && plan.prevY != null) {
    const slotCenterX = Math.round(x + w / 2);
    const linkPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    linkPath.setAttribute('class', 'preview-link');
    let d = '';
    const isStaffTarget = plan.targetManager && plan.targetManager.RelationType &&
      (plan.targetManager.RelationType === 'personal' || plan.targetManager.RelationType === 'personalstaff' || plan.targetManager.RelationType === 'staff');

    if (plan.insertAfterNode == null && isStaffTarget) {
      const mgrPos = positions.get(plan.targetManager);
      if (mgrPos) {
        const staffRightX = Math.round(mgrPos.x + (plan.targetManager._w || NODE_W_MIN));
        const staffMidY = Math.round(mgrPos.y + NODE_H / 2);
        d = `M ${staffRightX} ${staffMidY} L ${slotCenterX} ${staffMidY} L ${slotCenterX} ${y}`;
      } else {
        d = `M ${slotCenterX} ${Math.round(plan.prevY)} L ${slotCenterX} ${y}`;
      }
    } else {
      d = `M ${slotCenterX} ${Math.round(plan.prevY)} L ${slotCenterX} ${y}`;
    }

    // If there is a subsequent child in this vertical column, link from shadow slot bottom to that child top
    if (plan.targetManager && plan.targetManager._children) {
      const sorted = (plan.targetManager._children || [])
        .filter(c => c.ID !== draggingNode?.ID && positions.has(c) && !isHiddenByCollapse(c))
        .sort((a, b) => (positions.get(a)?.y || 0) - (positions.get(b)?.y || 0));
      const nextIdx = plan.insertAfterNode == null ? 0 : (sorted.indexOf(plan.insertAfterNode) + 1);
      if (nextIdx >= 0 && nextIdx < sorted.length) {
        const nextChild = sorted[nextIdx];
        const nextPos = positions.get(nextChild);
        if (nextPos) {
          const shiftY = NODE_H + V_GAP;
          const nextTop = Math.round(nextPos.y + shiftY);
          d += ` M ${slotCenterX} ${y + h} L ${slotCenterX} ${nextTop}`;
        }
      }
    }

    linkPath.setAttribute('d', d.trim());
    shadowSlotGroup.appendChild(linkPath);
  } else if (plan.type === 'on_node' && plan.targetManager) {
    const mgrPos = positions.get(plan.targetManager);
    if (mgrPos) {
      const mgrDisp = (plan.nodeDisplacements && plan.nodeDisplacements.get(plan.targetManager)) || { dx: 0, dy: 0 };
      const isStaffTarget = plan.targetManager.RelationType && (plan.targetManager.RelationType === 'personal' || plan.targetManager.RelationType === 'personalstaff' || plan.targetManager.RelationType === 'staff');

      const linkPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      linkPath.setAttribute('class', 'preview-link');

      if (isStaffTarget) {
        if (plan.insertAfterNode) {
          const lastPos = positions.get(plan.insertAfterNode);
          const slotCenterX = Math.round(x + w / 2);
          const lastBottom = Math.round((lastPos?.y || 0) + NODE_H);
          linkPath.setAttribute('d', `M ${slotCenterX} ${lastBottom} L ${slotCenterX} ${y}`);
        } else {
          // Staff undercommand preview link: connects from staff right edge to shadow slot
          const staffRightX = Math.round(mgrPos.x + mgrDisp.dx + (plan.targetManager._w || NODE_W_MIN));
          const staffMidY = Math.round(mgrPos.y + mgrDisp.dy + NODE_H / 2);
          const slotMidY = Math.round(y + h / 2);
          const midX = Math.round((staffRightX + x) / 2);
          if (Math.abs(staffMidY - slotMidY) <= 2) {
            linkPath.setAttribute('d', `M ${staffRightX} ${staffMidY} L ${x} ${slotMidY}`);
          } else {
            linkPath.setAttribute('d', `M ${staffRightX} ${staffMidY} L ${midX} ${staffMidY} L ${midX} ${slotMidY} L ${x} ${slotMidY}`);
          }
        }
      } else {
        const mgrCenterX = Math.round(mgrPos.x + mgrDisp.dx + (plan.targetManager._w || NODE_W_MIN) / 2);
        const mgrBottomY = Math.round(mgrPos.y + mgrDisp.dy + NODE_H);

        if (isSingleOrVertical) {
          // Perfectly centered under manager: 100% straight vertical line!
          x = Math.round(mgrCenterX - w / 2);
          linkPath.setAttribute('d', `M ${mgrCenterX} ${mgrBottomY} L ${mgrCenterX} ${y}`);
        } else {
          // Multi-branch horizontal layout: orthogonal bus bar link with exact aligned busY
          const slotCenterX = Math.round(x + w / 2);
          const busY = getManagerBusY(plan.targetManager, y);
          const hasExistingBusBar = !!document.querySelector(`path.link.bus-bar[data-mgr-id="${plan.targetManager.ID}"]`);
          if (hasExistingBusBar) {
            // Bus bar is already continuous solid across all children and slot; drop line from bus bar into slot
            linkPath.setAttribute('d', `M ${slotCenterX} ${busY} L ${slotCenterX} ${y}`);
          } else {
            // No bus bar existed yet, draw full path from manager
            linkPath.setAttribute('d', `M ${mgrCenterX} ${mgrBottomY} L ${mgrCenterX} ${busY} L ${slotCenterX} ${busY} L ${slotCenterX} ${y}`);
          }
        }
      }
      shadowSlotGroup.appendChild(linkPath);
    }
  }

  // Shadow box rectangle
  const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  rect.setAttribute('class', 'shadow-box');
  rect.setAttribute('x', x);
  rect.setAttribute('y', y);
  rect.setAttribute('width', w);
  rect.setAttribute('height', h);
  rect.setAttribute('rx', 6);
  rect.setAttribute('ry', 6);
  shadowSlotGroup.appendChild(rect);

  // Avatar placeholder circle
  const avatar = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  avatar.setAttribute('cx', x + 24);
  avatar.setAttribute('cy', y + h / 2);
  avatar.setAttribute('r', 16);
  avatar.setAttribute('fill', plan.isValid ? 'rgba(0, 247, 255, 0.12)' : 'rgba(255, 91, 91, 0.15)');
  avatar.setAttribute('stroke', plan.isValid ? 'rgba(0, 247, 255, 0.5)' : 'rgba(255, 91, 91, 0.5)');
  avatar.setAttribute('stroke-dasharray', '3 2');
  shadowSlotGroup.appendChild(avatar);

  // Name text
  const nameText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  nameText.setAttribute('class', 'shadow-name');
  nameText.setAttribute('x', x + 48);
  nameText.setAttribute('y', y + 32);
  nameText.textContent = plan.isValid 
    ? `${draggingNode.Rank ? draggingNode.Rank + ' ' : ''}${draggingNode.Name || ''}`
    : 'Cannot drop here';
  shadowSlotGroup.appendChild(nameText);

  // Role text
  const roleText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  roleText.setAttribute('class', 'shadow-role');
  roleText.setAttribute('x', x + 48);
  roleText.setAttribute('y', y + 54);
  roleText.textContent = plan.isValid
    ? (plan.relationType === 'staff' ? (draggingNode.Position ? `${draggingNode.Position} (Staff)` : 'Staff') : (draggingNode.Position || draggingNode.Appt || 'Subordinate'))
    : '(Descendant of dragged node)';
  shadowSlotGroup.appendChild(roleText);
}

function startDrag(e, node){
  gDragLayer.innerHTML = '';
  shadowSlotGroup = null;
  currentDropPlan = null;
  resetDisplacedNodes();

  const origG = document.querySelector(`g.node[data-id="${node.ID}"]`);
  if (origG) origG.classList.add('dragging');

  // Hide undercommands and staff of this node at its source location
  const allSubtree = collectSubtreeNodes(node);
  const descendants = allSubtree.filter(n => n.ID !== node.ID);
  if (descendants.length > 0) {
    descendants.forEach(d => {
      const el = document.querySelector(`g.node[data-id="${d.ID}"]`);
      if (el) el.classList.add('drag-subtree-hidden');
      document.querySelectorAll(`path.link[data-child-id="${d.ID}"]`).forEach(l => l.classList.add('drag-subtree-hidden'));
      document.querySelectorAll(`path.link[data-mgr-id="${d.ID}"]`).forEach(l => l.classList.add('drag-subtree-hidden'));
    });
    // Hide outgoing links directly from the dragging node to its undercommands
    document.querySelectorAll(`path.link[data-mgr-id="${node.ID}"]`).forEach(l => l.classList.add('drag-subtree-hidden'));
    if (origG) origG.querySelectorAll('.toggle').forEach(t => t.classList.add('drag-subtree-hidden'));
  }

  const clone = document.createElementNS('http://www.w3.org/2000/svg','g');
  clone.setAttribute('class','drag-preview');
  const w = node._w || NODE_W_MIN;

  // If node has undercommands, visually show stacked cards beneath the floating node
  if (descendants.length > 0) {
    if (descendants.length > 1) {
      // Bottom-most stack layer (Layer 2)
      const stack2 = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      stack2.setAttribute('class', 'drag-stack-layer');
      stack2.setAttribute('x', 6);
      stack2.setAttribute('y', 8);
      stack2.setAttribute('width', w);
      stack2.setAttribute('height', NODE_H);
      stack2.setAttribute('rx', 6);
      stack2.setAttribute('ry', 6);
      stack2.setAttribute('fill', 'rgba(18, 22, 38, 0.65)');
      stack2.setAttribute('stroke', '#5eeaff');
      stack2.setAttribute('stroke-width', '1.2');
      stack2.setAttribute('stroke-opacity', '0.35');
      clone.appendChild(stack2);
    }

    // Intermediate stack layer (Layer 1)
    const stack1 = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    stack1.setAttribute('class', 'drag-stack-layer');
    stack1.setAttribute('x', 3);
    stack1.setAttribute('y', 4);
    stack1.setAttribute('width', w);
    stack1.setAttribute('height', NODE_H);
    stack1.setAttribute('rx', 6);
    stack1.setAttribute('ry', 6);
    stack1.setAttribute('fill', 'rgba(26, 32, 50, 0.82)');
    stack1.setAttribute('stroke', '#5eeaff');
    stack1.setAttribute('stroke-width', '1.4');
    stack1.setAttribute('stroke-opacity', '0.6');
    clone.appendChild(stack1);
  }

  // Front / main card
  const rect = document.createElementNS('http://www.w3.org/2000/svg','rect');
  rect.setAttribute('width', w); rect.setAttribute('height', NODE_H); rect.setAttribute('rx',6); rect.setAttribute('ry',6);
  rect.setAttribute('fill','rgba(35,40,60,.92)'); rect.setAttribute('stroke','#5eeaff'); rect.setAttribute('stroke-width','1.6');
  clone.appendChild(rect);

  const name = document.createElementNS('http://www.w3.org/2000/svg','text');
  name.setAttribute('x',44); name.setAttribute('y',28); name.setAttribute('class','name');
  name.setAttribute('fill','#cfe9ff'); name.textContent = `${node.Rank?node.Rank+' ':''}${node.Name||''}`;
  clone.appendChild(name);

  const role = document.createElementNS('http://www.w3.org/2000/svg','text');
  role.setAttribute('x',44); role.setAttribute('y',46); role.setAttribute('class','role'); role.setAttribute('fill','#93b5d3'); role.textContent = node.Position || '';
  clone.appendChild(role);

  // Stack count badge if node carries undercommands
  if (descendants.length > 0) {
    const badgeG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    badgeG.setAttribute('class', 'drag-stack-badge');
    const badgeRect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    badgeRect.setAttribute('x', w - 42);
    badgeRect.setAttribute('y', -8);
    badgeRect.setAttribute('width', 36);
    badgeRect.setAttribute('height', 18);
    badgeRect.setAttribute('rx', 9);
    badgeRect.setAttribute('fill', '#041d24');
    badgeRect.setAttribute('stroke', '#00f7ff');
    badgeRect.setAttribute('stroke-width', '1.2');
    badgeG.appendChild(badgeRect);

    const badgeText = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    badgeText.setAttribute('x', w - 24);
    badgeText.setAttribute('y', 5);
    badgeText.setAttribute('text-anchor', 'middle');
    badgeText.setAttribute('font-size', '11');
    badgeText.setAttribute('font-weight', '700');
    badgeText.setAttribute('fill', '#00f7ff');
    badgeText.textContent = `+${descendants.length}`;
    badgeG.appendChild(badgeText);
    clone.appendChild(badgeG);
  }

  gDragLayer.appendChild(clone);
  dragPreviewNode = clone;
  doDrag(e);
}

const SCROLL_ZONE = 100;
const SCROLL_SPEED = 15;

function autoScroll(e) {
  const rect = svg.getBoundingClientRect();
  let scrollX = 0;
  let scrollY = 0;

  if (e.clientX < rect.left + SCROLL_ZONE) {
    scrollX = -SCROLL_SPEED;
  } else if (e.clientX > rect.right - SCROLL_ZONE) {
    scrollX = SCROLL_SPEED;
  }

  if (e.clientY < rect.top + SCROLL_ZONE) {
    scrollY = -SCROLL_SPEED;
  } else if (e.clientY > rect.bottom - SCROLL_ZONE) {
    scrollY = SCROLL_SPEED;
  }

  if (scrollX !== 0 || scrollY !== 0) {
    origin.x += scrollX / scale;
    origin.y += scrollY / scale;
    targetOrigin.x = origin.x;
    targetOrigin.y = origin.y;
    targetScale = scale;
    if (zoomAnimationId) {
        cancelAnimationFrame(zoomAnimationId);
        zoomAnimationId = null;
    }
    updateViewBox();
  }
}

function doDrag(e){
  if(!dragPreviewNode || !draggingNode) return;

  autoScroll(e);

  const rect = svg.getBoundingClientRect();
  const vbW = 1600/scale, vbH = 900/scale;
  const pxPerUnitX = rect.width / vbW, pxPerUnitY = rect.height / vbH;
  const vx = origin.x + (e.clientX - rect.left)/pxPerUnitX;
  const vy = origin.y + (e.clientY - rect.top)/pxPerUnitY;
  dragPreviewNode.setAttribute('transform', `translate(${vx - (draggingNode._w||NODE_W_MIN)/2}, ${vy - NODE_H/2})`);

  const plan = computeDropPlan(vx, vy, e.clientX, e.clientY);
  currentDropPlan = plan;
  applyDropPlan(plan);
}

function endDrag(e){
  document.querySelectorAll('.drag-subtree-hidden').forEach(el => el.classList.remove('drag-subtree-hidden'));
  resetDisplacedNodes();
  if (shadowSlotGroup) {
    shadowSlotGroup.remove();
    shadowSlotGroup = null;
  }
  gDragLayer.innerHTML = '';
  document.querySelectorAll('g.node').forEach(g=> g.classList.remove('dragging','drag-over'));

  if (!draggingNode) {
    currentDropPlan = null;
    dragStarted = false;
    return;
  }

  const plan = currentDropPlan;
  currentDropPlan = null;

  if (plan && plan.isValid && plan.targetManager) {
    const target = plan.targetManager;
    if (isAncestor(draggingNode, target)) {
      const g = document.querySelector(`g.node[data-id="${target.ID}"]`);
      if (g) { g.classList.add('flash'); setTimeout(()=> g.classList.remove('flash'), 900); }
    } else {
      pushHistory();
      draggingNode.ManagerID = target["Army No"] || target.ID;
      draggingNode.RelationType = plan.relationType || 'undercommand';

      if (plan.relationType === 'staff') {
        target._staffVisible = true;
      } else {
        const isStaffTarget = target.RelationType && (target.RelationType === 'personal' || target.RelationType === 'personalstaff' || target.RelationType === 'staff');
        if (isStaffTarget) {
          target._staffChildrenExpanded = true;
        }
      }

      // Do not manually change serial position; always preserve the position in the underlying dataset array (by Ser order)
      data.sort((a, b) => (parseFloat(a.Ser) || 0) - (parseFloat(b.Ser) || 0));

      buildTree(); 
      layoutAndRender();
      saveDataToServer(data);
    }
  } else if (!plan || plan.type === 'none') {
    if (!draggingNode.ManagerID) {
      const rect = svg.getBoundingClientRect();
      const vbW = 1600/scale, vbH = 900/scale;
      const pxPerUnitX = rect.width / vbW;
      const vx = origin.x + (e.clientX - rect.left)/pxPerUnitX;
      const newManualX = vx - (draggingNode._w||NODE_W_MIN)/2;
      const oldManualX = draggingNode._manualX != null ? draggingNode._manualX : (positions.get(draggingNode)?.x || 0);
      if (Math.abs(newManualX - oldManualX) > 5) {
        pushHistory();
        draggingNode._manualX = newManualX;
        buildTree(); 
        layoutAndRender();
        saveDataToServer(data);
      }
    }
  }

  draggingNode = null;
  dragPreviewNode = null;
  dragStarted = false;
}

function nodeAtClientXY(clientX, clientY){
  const rect = svg.getBoundingClientRect();
  const vbW = 1600/scale, vbH = 900/scale;
  const pxPerUnitX = rect.width / vbW, pxPerUnitY = rect.height / vbH;

  // If hovering over an active shadow slot for an in-between or appended placement,
  // do not hit test any background node that was previously in this vacated spot!
  if (currentDropPlan && currentDropPlan.isValid && currentDropPlan.previewX != null && currentDropPlan.previewY != null) {
    if (currentDropPlan.type === 'between_nodes' || currentDropPlan.type === 'between_staff' || currentDropPlan.insertAfterNode != null) {
      const pw = currentDropPlan.previewW || (draggingNode && draggingNode._w) || NODE_W_MIN;
      const curVx = origin.x + (clientX - rect.left) / pxPerUnitX;
      const curVy = origin.y + (clientY - rect.top) / pxPerUnitY;
      if (curVx >= currentDropPlan.previewX - 10 && curVx <= currentDropPlan.previewX + pw + 10 &&
          curVy >= currentDropPlan.previewY - 10 && curVy <= currentDropPlan.previewY + NODE_H + 10) {
        return null;
      }
    }
  }

  for(const n of data){
    if(isHiddenByCollapse(n)) continue;
    const p = positions.get(n); if(!p) continue;
    const disp = (typeof displacedNodesMap !== 'undefined' && currentDropPlan && currentDropPlan.nodeDisplacements) 
      ? currentDropPlan.nodeDisplacements.get(n) : null;
    const extraX = disp ? disp.dx : 0;
    const extraY = disp ? disp.dy : 0;
    const sx = (p.x + extraX - origin.x) * pxPerUnitX + rect.left;
    const sy = (p.y + extraY - origin.y) * pxPerUnitY + rect.top;
    const sw = (n._w || NODE_W_MIN) * pxPerUnitX, sh = NODE_H * pxPerUnitY;
    if(clientX >= sx && clientX <= sx + sw && clientY >= sy && clientY <= sy + sh) return n;
  }
  return null;
}


function isAncestor(a,b){
  let cur = b;
  const visited = new Set();
  while(cur && cur.ManagerID){
    if(visited.has(cur.ID)) break; visited.add(cur.ID);
    if(cur.ManagerID === a["Army No"] || cur.ManagerID === a.ID) return true;
    cur = nodesById.get(cur.ManagerID);
  }
  return false;
}

/* ---------- Expand/collapse all ---------- */
const expandAllBtn = document.getElementById('expandAllBtn');
if (expandAllBtn) {
  expandAllBtn.addEventListener('click', ()=>{
    data.forEach(n=>{
      if(n._children && n._children.length) n._collapsed=false;
      if (n._staff && n._staff.length > 0) {
        n._staffVisible = true;
      }
    });
    layoutAndRender();
  });
}
const collapseAllBtn = document.getElementById('collapseAllBtn');
if (collapseAllBtn) {
  collapseAllBtn.addEventListener('click', ()=>{
    recomputeVisibility();
    const visibleNodes = VISIBLE_NODE_SET ? data.filter(n => VISIBLE_NODE_SET.has(n.ID)) : data;
    const visibleRoots = visibleNodes.filter(n => !n.ManagerID || !visibleNodes.some(v => v.ID === n.ManagerID));
    let highest = null;
    if (visibleRoots.length > 0) {
      highest = visibleRoots[0];
      highest._collapsed = false;
    }
    visibleNodes.forEach(n => {
      if (n._children && n._children.length) {
        n._collapsed = n === highest ? false : true;
      }
      if (n._staff && n._staff.length > 0) {
        n._staffVisible = false;
        n._staff.forEach(st => { if (st) st._staffChildrenExpanded = false; });
      }
    });
    layoutAndRender();
  });
}

/* ---------- Undo/Redo UI handled globally in app.js ---------- */

// Render Guard - verifies nodes are visible and re-renders if needed (non-intrusive)
const RenderGuard = (() => {
  let attempts = 0;
  const MAX_ATTEMPTS = 10;
  const RETRY_DELAY_MS = 300;

  function isRendered() {
    const domNodes = document.querySelectorAll('#nodes g.node').length;
    const positionsReady = positions && typeof positions.size === 'number' && positions.size > 0;
    return domNodes > 0 && positionsReady;
  }

  function hasData() {
    return Array.isArray(window.data) && window.data.length > 0;
  }

  function checkOnce() {
    const sw = document.getElementById('stageWrap');
    const chartVisible = !!sw && getComputedStyle(sw).display !== 'none';
    if (!chartVisible || !hasData()) return;

    if (!isRendered() && attempts < MAX_ATTEMPTS) {
      attempts++;
      try { layoutAndRender(); } catch (e) { /* ignore */ }
      setTimeout(checkOnce, RETRY_DELAY_MS);
    } else {
      attempts = 0;
    }
  }

  return {
    schedule() { setTimeout(checkOnce, 0); }
  };
})();

// Window resizing
window.addEventListener('resize', ()=> updateViewBox());

function initChartPage() {
    if (document.getElementById('stage')) {
        updateViewBox();
        if (data && data.length) {
            buildTree();
            layoutAndRender();
        }
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initChartPage);
} else {
    initChartPage();
}
