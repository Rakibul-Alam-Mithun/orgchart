/* ==========================================================================
   DATA TABLE LOGIC (data.js)
   ========================================================================== */


function renderDataTable() {
  const container = document.getElementById('dataTableContainer');
  if (!container) return;
  container.innerHTML = '';

  const dataWrap = document.getElementById('dataWrap');
  let filterContainer = document.getElementById('filterContainer');
  if (!filterContainer) {
    filterContainer = document.createElement('div');
    filterContainer.id = 'filterContainer';
    filterContainer.style.padding = '20px 20px 0 20px';
    filterContainer.style.display = 'flex';
    filterContainer.style.alignItems = 'flex-start';
    filterContainer.style.gap = '10px';
    filterContainer.style.flexWrap = 'wrap';
    dataWrap.insertBefore(filterContainer, container);
  }
  filterContainer.innerHTML = '';

  if (activeFilters.length === 0) {
    activeFilters.push({ column: '', selectedValues: [], isMultiSelectDropdownOpen: false });
  }

  const searchableColumns = ["Posting", "Rank", "Arms", "Dist", "Course", "Cadre", "Specialist", "Gender", "Religion", "Punishment", "Marital Status", "Blood Gp", "Med Cat", "Med", "IPFT", "RET", "Passport No"];

  activeFilters.forEach((filter, index) => {
    let dataForCurrentDropdown = [...data];
    for (let i = 0; i < index; i++) {
      const prevFilter = activeFilters[i];
      if (prevFilter.column && prevFilter.selectedValues.length > 0) {
        dataForCurrentDropdown = dataForCurrentDropdown.filter(node => {
          const cellValue = node[prevFilter.column];
          if (!cellValue) return false;
          const cellParts = cellValue.split(',').map(part => part.trim());
          return prevFilter.selectedValues.some(selectedValue => cellParts.includes(selectedValue));
        });
      }
    }
    const filterBox = document.createElement('div');
    filterBox.className = 'filter-box';
    filterBox.style.position = 'relative';
    filterContainer.appendChild(filterBox);

    const filterLabel = document.createElement('span');
    filterLabel.textContent = `Filter ${index + 1}:`;
    filterBox.appendChild(filterLabel);

    const columnSelect = document.createElement('select');
    columnSelect.className = 'filter-select';
    columnSelect.dataset.filterIndex = index;

    const selectOption = document.createElement('option');
    selectOption.value = '';
    selectOption.textContent = 'Select';
    columnSelect.appendChild(selectOption);

    const selectedColumnsInPreviousFilters = activeFilters.slice(0, index).map(f => f.column).filter(c => c !== '');

    searchableColumns.forEach(col => {
      if (!selectedColumnsInPreviousFilters.includes(col) || col === filter.column) {
        const option = document.createElement('option');
        option.value = col;
        option.textContent = col;
        if (col === filter.column) {
          option.selected = true;
        }
        columnSelect.appendChild(option);
      }
    });
    filterBox.appendChild(columnSelect);

    const multiSelectContainer = document.createElement('div');
    multiSelectContainer.className = 'multi-select-container';
    filterBox.appendChild(multiSelectContainer);

    const selectButton = document.createElement('button');
    selectButton.className = 'filter-select';
    selectButton.dataset.filterIndex = index;
    multiSelectContainer.appendChild(selectButton);

    const checkboxContainer = document.createElement('div');
    checkboxContainer.className = 'checkbox-container-wrapper';
    checkboxContainer.style.display = filter.isMultiSelectDropdownOpen ? 'block' : 'none';
    multiSelectContainer.appendChild(checkboxContainer);

    if (!filter.column || filter.column === '') {
      multiSelectContainer.style.display = 'none';
    } else {
      multiSelectContainer.style.display = 'inline-block';
    }

    setTimeout(() => {
      const columnSelectWidth = columnSelect.offsetWidth;
      multiSelectContainer.style.width = `${columnSelectWidth}px`;
      selectButton.style.width = `${columnSelectWidth}px`;
    }, 0);

    function updateSelectButtonText() {
      if (filter.selectedValues.length === 0) {
        selectButton.textContent = 'All';
      } else if (filter.selectedValues.length === 1) {
        selectButton.textContent = filter.selectedValues[0];
      } else {
        selectButton.textContent = `${filter.selectedValues.length} selected`;
      }
    }

    function populateValueCheckboxes(column, filterIndex, dataToFilter) {
      checkboxContainer.innerHTML = '';
      const allValues = [];
      let hasEmpty = false;
      const prevScroll = (activeFilters[filterIndex] && activeFilters[filterIndex]._scrollTop) ? activeFilters[filterIndex]._scrollTop : 0;

      let filteredData = filterByVisibility(dataToFilter);

      filteredData.forEach(item => {
        const cellValue = item[column];
        if (cellValue === null || cellValue === undefined || cellValue.trim() === '') {
          hasEmpty = true;
        } else {
          let processedValue = cellValue;
          if (column === 'Rank') {
            processedValue = cellValue.replace(/\s*\(.*\)\s*/g, '').trim();
          }
          const parts = processedValue.split(',').map(part => part.trim());
          parts.forEach(part => {
            if (part) {
              allValues.push(part);
            }
          });
        }
      });

      let uniqueValues = [...new Set(allValues)];

      if (column === 'Dist') {
        uniqueValues.sort((a, b) => a.localeCompare(b));
      }

      if (hasEmpty && !uniqueValues.includes('')) {
        uniqueValues.unshift('');
      }

      activeFilters[filterIndex].selectedValues = activeFilters[filterIndex].selectedValues.filter(selectedValue => uniqueValues.includes(selectedValue));

      const selectedSet = new Set(activeFilters[filterIndex].selectedValues || []);
      const allSelected = uniqueValues.length > 0 && uniqueValues.every(v => selectedSet.has(v));

      const allDiv = document.createElement('div');
      allDiv.className = 'checkbox-item';
      const allCheckbox = document.createElement('input');
      allCheckbox.type = 'checkbox';
      allCheckbox.id = `checkbox-${filterIndex}-__all__`;
      allCheckbox.value = '__all__';
      allCheckbox.checked = allSelected;
      const allLabel = document.createElement('label');
      allLabel.htmlFor = allCheckbox.id;
      allLabel.textContent = 'All';
      allCheckbox.addEventListener('change', () => {
        const currentScroll = checkboxContainer.scrollTop;
        if (allCheckbox.checked) {
          activeFilters[filterIndex].selectedValues = uniqueValues.slice();
        } else {
          activeFilters[filterIndex].selectedValues = [];
        }
        activeFilters[filterIndex]._scrollTop = currentScroll;
        renderDataTable();
      });
      allDiv.appendChild(allCheckbox);
      allDiv.appendChild(allLabel);
      checkboxContainer.appendChild(allDiv);

      uniqueValues.forEach(val => {
        const displayVal = val === '' ? '(Empty)' : val;
        const checkboxDiv = document.createElement('div');
        checkboxDiv.className = 'checkbox-item';

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.value = val;
        checkbox.id = `checkbox-${filterIndex}-${displayVal.replace(/\s/g, '-')}`;
        if (activeFilters[filterIndex].selectedValues.includes(val)) {
          checkbox.checked = true;
        }
        checkbox.addEventListener('change', () => {
          const currentScroll = checkboxContainer.scrollTop;
          activeFilters[filterIndex].selectedValues = Array.from(checkboxContainer.querySelectorAll('input:checked')).map(cb => cb.value);
          activeFilters[filterIndex].selectedValues = activeFilters[filterIndex].selectedValues.filter(v => v !== '__all__');
          activeFilters[filterIndex]._scrollTop = currentScroll;
          renderDataTable();
        });

        const label = document.createElement('label');
        label.htmlFor = checkbox.id;
        label.textContent = displayVal;

        checkboxDiv.appendChild(checkbox);
        checkboxDiv.appendChild(label);
        checkboxContainer.appendChild(checkboxDiv);
      });
      updateSelectButtonText();
      checkboxContainer.scrollTop = prevScroll;
    }

    populateValueCheckboxes(filter.column, index, dataForCurrentDropdown);

    selectButton.addEventListener('click', () => {
      activeFilters[index].isMultiSelectDropdownOpen = !activeFilters[index].isMultiSelectDropdownOpen;
      renderDataTable();
    });

    columnSelect.addEventListener('change', (e) => {
      activeFilters[index].column = e.target.value;
      activeFilters[index].selectedValues = [];
      activeFilters[index].isMultiSelectDropdownOpen = false;
      renderDataTable();
    });

    if (activeFilters.length > 1) {
      const removeFilterBtn = document.createElement('button');
      removeFilterBtn.textContent = 'x';
      removeFilterBtn.className = 'btn clear-filter-btn';
      removeFilterBtn.style.position = 'absolute';
      removeFilterBtn.style.top = '5px';
      removeFilterBtn.style.right = '5px';
      removeFilterBtn.style.padding = '2px 6px';
      removeFilterBtn.style.fontSize = '10px';
      removeFilterBtn.addEventListener('click', () => {
        activeFilters.splice(index, 1);
        renderDataTable();
      });
      filterBox.appendChild(removeFilterBtn);
    }
  });

  const addAnotherFilterBtn = document.createElement('button');
  addAnotherFilterBtn.id = 'addAnotherFilterBtn';
  addAnotherFilterBtn.textContent = 'Add Another Filter';
  addAnotherFilterBtn.className = 'btn add-filter-btn';
  addAnotherFilterBtn.style.marginLeft = '0px';
  addAnotherFilterBtn.style.marginTop = '-1px';
  addAnotherFilterBtn.addEventListener('click', () => {
    activeFilters.push({ column: '', selectedValues: [], isMultiSelectDropdownOpen: false });
    renderDataTable();
  });
  filterContainer.appendChild(addAnotherFilterBtn);

  const clearAllFiltersBtn = document.createElement('button');
  clearAllFiltersBtn.id = 'clearAllFiltersBtn';
  clearAllFiltersBtn.textContent = 'Clear All Filters';
  clearAllFiltersBtn.className = 'btn clear-filter-btn';
  clearAllFiltersBtn.style.marginLeft = '10px';
  clearAllFiltersBtn.addEventListener('click', () => {
    activeFilters = [{ column: '', selectedValues: [], isMultiSelectDropdownOpen: false }];
    renderDataTable();
  });
  filterContainer.appendChild(clearAllFiltersBtn);

  const spacer = document.createElement('div');
  spacer.style.flexGrow = '1';
  filterContainer.appendChild(spacer);

  const editDataBtnElem = document.createElement('button');
  editDataBtnElem.id = 'editDataBtn';
  editDataBtnElem.textContent = 'Edit Data';
  editDataBtnElem.className = 'btn edit-data-btn';
  filterContainer.appendChild(editDataBtnElem);

  const saveDataBtnElem = document.createElement('button');
  saveDataBtnElem.id = 'saveDataBtn';
  saveDataBtnElem.textContent = 'Save Data';
  saveDataBtnElem.className = 'btn save-data-btn';
  saveDataBtnElem.style.display = 'none';
  filterContainer.appendChild(saveDataBtnElem);

  const firstFilter = activeFilters[0];
  if (firstFilter && firstFilter.column !== '') {
    addAnotherFilterBtn.style.display = 'block';
  } else {
    addAnotherFilterBtn.style.display = 'none';
  }

  if (isEditing) {
    editDataBtnElem.style.display = 'none';
    saveDataBtnElem.style.display = 'inline-block';
  } else {
    editDataBtnElem.style.display = 'inline-block';
    saveDataBtnElem.style.display = 'none';
  }

  const table = document.createElement('table');
  table.className = 'data-table';
  table.id = 'main-data-table';

  const headers = ["Serial", "Army No", "Rank", "Name", "Arms", "Appt", "Dist", "Posting", "Joined Army", "Qual", "Course", "Cadre", "Religion", "Punishment", "Marital Status", "Blood Gp", "Med Cat", "Med", "IPFT", "RET", "Passport No"];

  let accessFilteredData = getVisibleData();
  
  accessFilteredData.forEach((node, index) => {
    node._serial = index + 1;
  });
  
  let currentFilteredData = accessFilteredData;
  
  activeFilters.forEach(filter => {
    if (filter.column && filter.selectedValues.length > 0) {
      currentFilteredData = currentFilteredData.filter(node => {
        const cellValue = node[filter.column];

        if (filter.selectedValues.includes('')) {
          if (cellValue === null || cellValue === undefined || String(cellValue).trim() === '') {
            return true;
          }
        }

        if (cellValue === null || cellValue === undefined || String(cellValue).trim() === '') {
          return false;
        }

        let valuesToMatch = [];
        if (filter.column === 'Rank') {
          const cleanedCellValue = cellValue.replace(/\s*\(.*\)\s*/g, '').trim();
          valuesToMatch = cleanedCellValue.split(',').map(part => part.trim());
        } else {
          valuesToMatch = cellValue.split(',').map(part => part.trim());
        }

        const filteredValuesToMatch = valuesToMatch.filter(val => val !== '' || filter.selectedValues.includes(''));
        return filter.selectedValues.some(selectedValue => filteredValuesToMatch.includes(selectedValue));
      });
    }
  });

  const columnWidths = {};
  const PADDING_WIDTH = 30;
  const MIN_COL_WIDTH = 80;

  headers.forEach(header => {
    let maxWidth = measureTextWidthForTable(header, '600 1em Inter, system-ui, Segoe UI, Roboto, Arial');
    currentFilteredData.forEach(node => {
      const cellValue = node[header] || '';
      const textWidth = measureTextWidthForTable(cellValue, '1em Inter, system-ui, Segoe UI, Roboto, Arial');
      maxWidth = Math.max(maxWidth, textWidth);
    });
    columnWidths[header] = Math.max(MIN_COL_WIDTH, maxWidth + PADDING_WIDTH);
    if (header === 'Serial') {
      columnWidths[header] = Math.max(100, maxWidth + PADDING_WIDTH);
    }
  });

  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  headers.forEach(headerText => {
    const th = document.createElement('th');
    th.textContent = headerText;
    th.style.width = `${columnWidths[headerText]}px`;
    headerRow.appendChild(th);
  });
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');

  currentFilteredData.forEach(node => {
    const row = document.createElement('tr');
    headers.forEach(header => {
      const cell = document.createElement('td');
      if (header === 'Serial') {
        const container = document.createElement('div');
        container.style.position = 'relative';
        container.style.display = 'flex';
        container.style.alignItems = 'center';
        container.style.justifyContent = 'space-between';
        container.style.width = '120%';
        
        const textSpan = document.createElement('span');
        textSpan.textContent = node._serial || '';
        textSpan.style.lineHeight = '16px';
        container.appendChild(textSpan);
        
        const buttonContainer = document.createElement('div');
        buttonContainer.style.visibility = 'hidden';
        buttonContainer.style.display = 'flex';
        buttonContainer.style.position = 'absolute';
        buttonContainer.style.right = '10px';
        buttonContainer.style.top = '50%';
        buttonContainer.style.transform = 'translateY(-50%)';
        buttonContainer.style.flexDirection = 'row';
        buttonContainer.style.gap = '6px';
        
        const upButton = document.createElement('button');
        upButton.textContent = '↑';
        upButton.style.fontSize = '12px';
        upButton.style.fontWeight = 'bold';
        upButton.style.padding = '0';
        upButton.style.border = '1px solid rgba(255,255,255,0.2)';
        upButton.style.background = 'rgba(255,255,255,0.1)';
        upButton.style.borderRadius = '3px';
        upButton.style.transition = 'background 0.2s';
        upButton.style.cursor = 'pointer';
        upButton.style.color = 'white';
        upButton.style.width = '16px';
        upButton.style.height = '16px';
        upButton.style.lineHeight = '16px';
        
        const downButton = document.createElement('button');
        downButton.textContent = '↓';
        downButton.style.fontSize = '12px';
        downButton.style.fontWeight = 'bold';
        downButton.style.padding = '0';
        downButton.style.border = '1px solid rgba(255,255,255,0.2)';
        downButton.style.background = 'rgba(255,255,255,0.1)';
        downButton.style.borderRadius = '3px';
        downButton.style.transition = 'background 0.2s';
        downButton.style.cursor = 'pointer';
        downButton.style.color = 'white';
        downButton.style.width = '16px';
        downButton.style.height = '16px';
        downButton.style.lineHeight = '16px';
        
        upButton.addEventListener('mouseenter', () => upButton.style.background = 'rgba(255,255,255,0.2)');
        upButton.addEventListener('mouseleave', () => upButton.style.background = 'rgba(255,255,255,0.1)');
        downButton.addEventListener('mouseenter', () => downButton.style.background = 'rgba(255,255,255,0.2)');
        downButton.addEventListener('mouseleave', () => downButton.style.background = 'rgba(255,255,255,0.1)');
        
        upButton.addEventListener('click', () => {
          const container = document.getElementById('dataTableContainer');
          const scrollTop = container.scrollTop;
          const currentIndex = data.findIndex(n => n.ID === node.ID);
          const accessFilteredData = getVisibleData();
          const visibleIndex = accessFilteredData.findIndex(n => n.ID === node.ID);
          if (visibleIndex > 0) {
            const aboveNode = accessFilteredData[visibleIndex - 1];
            const aboveIndex = data.findIndex(n => n.ID === aboveNode.ID);
            [data[currentIndex], data[aboveIndex]] = [data[aboveIndex], data[currentIndex]];
            data.forEach((n, idx) => n.Ser = (idx + 1).toString());
            if (typeof reorderPersonnelOnServer === 'function') {
              reorderPersonnelOnServer(data.map(n => n['Army No'] || n.ID));
            } else {
              saveDataToServer(data);
            }
            renderDataTable();
            container.scrollTop = scrollTop;
          }
        });
        
        downButton.addEventListener('click', () => {
          const container = document.getElementById('dataTableContainer');
          const scrollTop = container.scrollTop;
          const currentIndex = data.findIndex(n => n.ID === node.ID);
          const accessFilteredData = getVisibleData();
          const visibleIndex = accessFilteredData.findIndex(n => n.ID === node.ID);
          if (visibleIndex < accessFilteredData.length - 1) {
            const belowNode = accessFilteredData[visibleIndex + 1];
            const belowIndex = data.findIndex(n => n.ID === belowNode.ID);
            [data[currentIndex], data[belowIndex]] = [data[belowIndex], data[currentIndex]];
            data.forEach((n, idx) => n.Ser = (idx + 1).toString());
            if (typeof reorderPersonnelOnServer === 'function') {
              reorderPersonnelOnServer(data.map(n => n['Army No'] || n.ID));
            } else {
              saveDataToServer(data);
            }
            renderDataTable();
            container.scrollTop = scrollTop;
          }
        });
        
        buttonContainer.appendChild(upButton);
        buttonContainer.appendChild(downButton);
        container.appendChild(buttonContainer);
        cell.appendChild(container);
        
        cell.style.position = 'relative';
        
        cell.addEventListener('mouseenter', () => {
          buttonContainer.style.visibility = 'visible';
        });
        cell.addEventListener('mouseleave', () => {
          buttonContainer.style.visibility = 'hidden';
        });
      } else if (isEditing && header !== 'Posting' && header !== 'Army No') {
        const input = document.createElement('input');
        input.type = 'text';
        input.value = node[header] || '';
        input.dataset.id = node.ID;
        input.dataset.header = header;
        input.classList.add('editable-cell-input');
        cell.appendChild(input);
      } else if (header === 'Name' && !isEditing) {
        cell.classList.add('name-cell');
        const link = document.createElement('a');
        link.className = 'name-cell-link';
        const nodeId = node.ID || node['Army No'] || node['Ser'] || '';
        link.href = `profile.html?id=${encodeURIComponent(nodeId)}`;
        link.textContent = node[header] || '';

        const saveNodeData = () => {
          try {
            sessionStorage.setItem('profile_node_' + nodeId, JSON.stringify(node));
            localStorage.setItem('profile_node_' + nodeId, JSON.stringify(node));
          } catch (_) {}
        };
        link.addEventListener('mousedown', saveNodeData);
        link.addEventListener('contextmenu', saveNodeData);

        link.addEventListener('click', (e) => {
          if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) {
            saveNodeData();
            return;
          }
          e.preventDefault();
          saveNodeData();
          openOverlay(node);
        });

        cell.appendChild(link);
      } else {
        cell.textContent = node[header] || '';
      }
      row.appendChild(cell);
    });
    tbody.appendChild(row);
  });
  table.appendChild(tbody);

  container.appendChild(table);

  const editDataBtnElemRef = document.getElementById('editDataBtn');
  const saveDataBtnElemRef = document.getElementById('saveDataBtn');

  if (editDataBtnElemRef && saveDataBtnElemRef) {
    editDataBtnElemRef.onclick = () => {
      const container = document.getElementById('dataTableContainer');
      const scrollTop = container.scrollTop;
      isEditing = true;
      renderDataTable();
      container.scrollTop = scrollTop;
    };

    saveDataBtnElemRef.onclick = async () => {
      const container = document.getElementById('dataTableContainer');
      const scrollTop = container.scrollTop;
      isEditing = false;
      let hasChanges = false;
      const tableRows = document.querySelectorAll('#dataTableContainer tbody tr');
      
      const originalData = JSON.parse(JSON.stringify(data));
      
      const changedRows = [];
      tableRows.forEach(row => {
        const inputs = row.querySelectorAll('.editable-cell-input');
        if (inputs.length > 0) {
          const nodeId = inputs[0].dataset.id;
          const nodeToUpdate = data.find(n => n.ID === nodeId);
          if (nodeToUpdate) {
            const originalNode = originalData.find(n => n.ID === nodeId);
            let rowChanged = false;
            inputs.forEach(input => {
              const header = input.dataset.header;
              const newValue = input.value.trim();
              if (originalNode[header] !== newValue) {
                hasChanges = true;
                rowChanged = true;
                if (header === 'Rmk' && typeof recordRemarkEdit === 'function') {
                  recordRemarkEdit(nodeToUpdate['Army No'] || nodeToUpdate.ID);
                }
              }
              nodeToUpdate[header] = newValue;
            });
            if (rowChanged) changedRows.push(nodeToUpdate);
          }
        }
      });
      
      if (hasChanges) {
        pushHistory();
        if (typeof buildTree === 'function') buildTree();
        if (typeof layoutAndRender === 'function') layoutAndRender();
        renderDataTable();
        container.scrollTop = scrollTop;
        const saved = (typeof savePersonnelBatchToServer === 'function' && changedRows.length > 0)
          ? await savePersonnelBatchToServer(changedRows)
          : await saveDataToServer(data);
        if (saved) {
          showSaveNotification('Saved Successfully!', 'success');
        } else {
          if (typeof historyStack !== 'undefined' && Array.isArray(historyStack) && historyStack.length > 0) {
            historyStack.pop();
            if (typeof updateUndoRedoButtons === 'function') updateUndoRedoButtons();
          }
          data.length = 0;
          data.push(...originalData);
          if (typeof buildTree === 'function') buildTree();
          if (typeof layoutAndRender === 'function') layoutAndRender();
          renderDataTable();
          container.scrollTop = scrollTop;
          showSaveNotification('Failed to save changes.', 'error');
        }
      } else {
        showSaveNotification('No Changes', 'info');
        renderDataTable();
        container.scrollTop = scrollTop;
      }
    };
  }

  const resultCountSpan = document.createElement('span');
  resultCountSpan.id = 'resultCount';
  resultCountSpan.className = 'result-count';
  resultCountSpan.textContent = `Result: ${currentFilteredData.length}`;
  filterContainer.appendChild(resultCountSpan);
}

// Helper function to measure text width for table elements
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

function applyInitialUrlFiltersToDataTable() {
    try {
        const params = new URLSearchParams(window.location.search);
        const col = (params.get('col') || '').trim();
        const val = (params.get('val') || '').trim();
        const unit = (params.get('unit') || '').trim();
        const filtersToApply = [];
        if (unit) {
            filtersToApply.push({ column: 'Posting', selectedValues: [unit], isMultiSelectDropdownOpen: false });
        }
        if (col && val) {
            filtersToApply.push({ column: col, selectedValues: [val], isMultiSelectDropdownOpen: false });
        }
        if (filtersToApply.length > 0) {
            activeFilters.length = 0;
            filtersToApply.forEach(f => activeFilters.push(f));
        }
    } catch (_) {}
}

function initDataPage() {
    if (!document.getElementById('dataTableContainer')) return;
    applyInitialUrlFiltersToDataTable();
    if (typeof data !== 'undefined' && data && data.length) {
        renderDataTable();
    } else if (window.APP_DATA_READY) {
        // Data is ready but empty or not populated - still try to render
        renderDataTable();
    } else {
        // Data not ready yet - wait for the appDataReady event from app.js init()
        document.addEventListener('appDataReady', function onDataReady() {
            document.removeEventListener('appDataReady', onDataReady);
            if (document.getElementById('dataTableContainer')) {
                renderDataTable();
            }
        });
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDataPage);
} else {
    initDataPage();
}
