/**
 * Reusable Custom Confirmation Dialog Component
 * Designed to replace standard window.confirm() with a premium dark-themed experience.
 * Exposes: window.showCustomConfirm(options)
 */
(function () {
  // 1. Inject Styles
  const styleId = 'custom-confirm-styles';
  if (!document.getElementById(styleId)) {
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      .custom-confirm-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(4, 6, 12, 0.85);
        backdrop-filter: blur(12px);
        z-index: 99999;
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 0;
        transition: opacity 0.3s ease;
        font-family: 'Inter', system-ui, -apple-system, sans-serif;
      }
      .custom-confirm-backdrop.active {
        opacity: 1;
      }
      .custom-confirm-panel {
        background: linear-gradient(135deg, rgba(30, 35, 55, 0.95), rgba(15, 18, 30, 0.98));
        border: 1px solid rgba(0, 247, 255, 0.2);
        box-shadow: 0 15px 50px rgba(0, 0, 0, 0.6), 0 0 15px rgba(0, 247, 255, 0.1);
        border-radius: 16px;
        width: 100%;
        max-width: 440px;
        padding: 32px;
        box-sizing: border-box;
        text-align: center;
        transform: scale(0.9);
        transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
        color: #e5ecf6;
      }
      .custom-confirm-backdrop.active .custom-confirm-panel {
        transform: scale(1);
      }
      .custom-confirm-title {
        font-family: 'Inter', sans-serif;
        font-size: 1.4rem;
        font-weight: 600;
        margin: 0 0 16px;
        color: #cfe9ff;
        letter-spacing: 0.5px;
      }
      .custom-confirm-message {
        font-size: 0.95rem;
        line-height: 1.6;
        color: #a5b5c9;
        margin: 0 0 28px;
      }
      .custom-confirm-actions {
        display: flex;
        gap: 16px;
        justify-content: center;
      }
      .custom-confirm-btn {
        padding: 10px 24px;
        border-radius: 8px;
        font-size: 0.95rem;
        font-weight: 600;
        cursor: pointer;
        transition: all 0.2s ease;
        border: none;
        outline: none;
      }
      .custom-confirm-btn-cancel {
        background: rgba(255, 255, 255, 0.08);
        color: #a5b5c9;
        border: 1px solid rgba(255, 255, 255, 0.1);
      }
      .custom-confirm-btn-cancel:hover {
        background: rgba(255, 255, 255, 0.15);
        color: #ffffff;
      }
      .custom-confirm-btn-confirm {
        background: rgba(0, 247, 255, 0.12);
        color: #7ffcff;
        border: 1px solid rgba(0, 247, 255, 0.3);
      }
      .custom-confirm-btn-confirm:hover {
        background: rgba(0, 247, 255, 0.25);
        box-shadow: 0 0 10px rgba(0, 247, 255, 0.2);
      }
      .custom-confirm-btn-destructive {
        background: rgba(255, 77, 79, 0.12);
        color: #ff7875;
        border: 1px solid rgba(255, 77, 79, 0.3);
      }
      .custom-confirm-btn-destructive:hover {
        background: rgba(255, 77, 79, 0.25);
        box-shadow: 0 0 10px rgba(255, 77, 79, 0.2);
      }
      
      /* Progress state */
      .custom-confirm-progress-container {
        display: none;
        flex-direction: column;
        align-items: center;
        gap: 12px;
      }
      .custom-confirm-progress-title {
        font-size: 0.95rem;
        color: #8fa0b5;
      }
      .custom-confirm-progress-track {
        width: 100%;
        height: 8px;
        background: rgba(0, 0, 0, 0.3);
        border-radius: 4px;
        overflow: hidden;
      }
      .custom-confirm-progress-bar {
        width: 0%;
        height: 100%;
        background: linear-gradient(90deg, #1aa1b2, #7ffcff);
        transition: width 0.15s ease-out;
      }
      
      /* Success state (checkmark animation) */
      .custom-confirm-success-container {
        display: none;
        flex-direction: column;
        align-items: center;
        animation: fadeIn 0.4s ease forwards;
      }
      .custom-confirm-success-msg {
        font-size: 1.1rem;
        font-weight: 500;
        color: #73d13d;
        margin-top: 12px;
        font-family: 'Inter', sans-serif;
      }
      .success-checkmark {
        width: 64px;
        height: 64px;
        border-radius: 50%;
        display: block;
        stroke-width: 2;
        stroke: #fff;
        stroke-miterlimit: 10;
        box-shadow: inset 0px 0px 0px #52c41a;
        animation: fill .4s ease-in-out .4s forwards, scale .3s ease-in-out .9s both;
        margin: 0 auto;
      }
      .success-checkmark__circle {
        stroke-dasharray: 166;
        stroke-dashoffset: 166;
        stroke-width: 2;
        stroke-miterlimit: 10;
        stroke: #52c41a;
        fill: none;
        animation: stroke 0.6s cubic-bezier(0.65, 0, 0.45, 1) forwards;
      }
      .success-checkmark__check {
        transform-origin: 50% 50%;
        stroke-dasharray: 48;
        stroke-dashoffset: 48;
        animation: stroke 0.3s cubic-bezier(0.65, 0, 0.45, 1) 0.6s forwards;
      }
      
      @keyframes stroke {
        100% { stroke-dashoffset: 0; }
      }
      @keyframes scale {
        0%, 100% { transform: none; }
        50% { transform: scale3d(1.1, 1.1, 1); }
      }
      @keyframes fill {
        100% { box-shadow: inset 0px 0px 0px 32px #52c41a; }
      }
      @keyframes fadeIn {
        from { opacity: 0; transform: translateY(10px); }
        to { opacity: 1; transform: translateY(0); }
      }
    `;
    document.head.appendChild(style);
  }

  // 2. Main Confirm Dialog Function
  window.showCustomConfirm = function (options) {
    return new Promise((resolve) => {
      const title = options.title || 'Confirm Action';
      const message = options.message || 'Are you sure you want to proceed?';
      const confirmText = options.confirmText || 'Confirm';
      const cancelText = options.cancelText || 'Cancel';
      const successMessage = options.successMessage || 'Completed successfully!';
      const isDestructive = options.isDestructive !== false; // default true for delete ops
      const progressText = options.progressText || 'Saving changes...';
      const onConfirm = options.onConfirm;

      // Create modal elements
      const backdrop = document.createElement('div');
      backdrop.className = 'custom-confirm-backdrop';
      
      const panel = document.createElement('div');
      panel.className = 'custom-confirm-panel';

      // Default Prompt State HTML
      const promptState = document.createElement('div');
      promptState.className = 'custom-confirm-prompt-state';
      promptState.innerHTML = `
        <h2 class="custom-confirm-title">${title}</h2>
        <p class="custom-confirm-message">${message}</p>
        <div class="custom-confirm-actions">
          <button class="custom-confirm-btn custom-confirm-btn-cancel">${cancelText}</button>
          <button class="custom-confirm-btn ${isDestructive ? 'custom-confirm-btn-destructive' : 'custom-confirm-btn-confirm'}">${confirmText}</button>
        </div>
      `;

      // Progress State HTML
      const progressState = document.createElement('div');
      progressState.className = 'custom-confirm-progress-container';
      progressState.innerHTML = `
        <div class="custom-confirm-progress-title">${progressText}</div>
        <div class="custom-confirm-progress-track">
          <div class="custom-confirm-progress-bar"></div>
        </div>
      `;

      // Success State HTML
      const successState = document.createElement('div');
      successState.className = 'custom-confirm-success-container';
      successState.innerHTML = `
        <svg class="success-checkmark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 52">
          <circle class="success-checkmark__circle" cx="26" cy="26" r="25" fill="none"/>
          <path class="success-checkmark__check" fill="none" d="M14.1 27.2l7.1 7.2 16.7-16.8"/>
        </svg>
        <div class="custom-confirm-success-msg">${successMessage}</div>
      `;

      panel.appendChild(promptState);
      panel.appendChild(progressState);
      panel.appendChild(successState);
      backdrop.appendChild(panel);
      document.body.appendChild(backdrop);

      // Trigger animations
      requestAnimationFrame(() => {
        backdrop.classList.add('active');
      });

      const cancelBtn = promptState.querySelector('.custom-confirm-btn-cancel');
      const confirmBtn = promptState.querySelector('.custom-confirm-btn-confirm, .custom-confirm-btn-destructive');

      // Close helper
      function closeConfirmModal() {
        backdrop.classList.remove('active');
        setTimeout(() => {
          backdrop.remove();
        }, 300);
      }

      // Event handlers
      cancelBtn.addEventListener('click', () => {
        closeConfirmModal();
        resolve(false);
      });

      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop && !confirmBtn.disabled) {
          closeConfirmModal();
          resolve(false);
        }
      });

      // Handle Confirm
      confirmBtn.addEventListener('click', async () => {
        // Disable buttons to prevent double-click
        confirmBtn.disabled = true;
        cancelBtn.disabled = true;

        if (typeof onConfirm === 'function') {
          // Transition to progress state
          promptState.style.display = 'none';
          progressState.style.display = 'flex';
          const progressBar = progressState.querySelector('.custom-confirm-progress-bar');

          // Smooth simulated progress loader tracking the actual promise
          let progress = 0;
          let progressFinished = false;

          const progressInterval = setInterval(() => {
            if (progressFinished) return;
            // Increments slower as it approaches 95%
            if (progress < 40) {
              progress += Math.floor(Math.random() * 8) + 4;
            } else if (progress < 75) {
              progress += Math.floor(Math.random() * 4) + 2;
            } else if (progress < 95) {
              progress += 1;
            }
            progressBar.style.width = Math.min(progress, 95) + '%';
          }, 60);

          try {
            // Run target confirm callback
            const success = await onConfirm();
            progressFinished = true;
            clearInterval(progressInterval);

            if (success !== false) {
              // Fill progress bar to 100%
              progressBar.style.width = '100%';
              await new Promise(r => setTimeout(r, 200));

              // Transition to success state
              progressState.style.display = 'none';
              successState.style.display = 'flex';

              // Hold showing tick mark, then close and resolve true
              setTimeout(() => {
                closeConfirmModal();
                resolve(true);
              }, 1600);
            } else {
              // If returned success === false explicitly
              closeConfirmModal();
              resolve(false);
            }
          } catch (err) {
            progressFinished = true;
            clearInterval(progressInterval);
            console.error('Action failed:', err);
            
            // Revert back to prompt state and show alert/error
            progressState.style.display = 'none';
            promptState.style.display = 'block';
            confirmBtn.disabled = false;
            cancelBtn.disabled = false;
            
            alert(err.message || 'Operation failed. Please try again.');
            resolve(false);
          }
        } else {
          // No callback provided, behave like standard positive confirm
          closeConfirmModal();
          resolve(true);
        }
      });
    });
  };
})();
