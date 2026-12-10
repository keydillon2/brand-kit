'use strict'

const { app, Menu, shell } = require('electron')
const { checkForUpdates } = require('./updater.cjs')

function buildMenu({ openSettings } = {}) {
  const isMac = process.platform === 'darwin'
  const name = app.getName()

  const settingsItem = () => ({
    label: 'Settings…',
    accelerator: 'CommandOrControl+,',
    click: () => openSettings?.(),
  })
  const updateItem = () => ({
    label: 'Check for Updates…',
    click: () => {
      void checkForUpdates({ silent: false })
    },
  })

  /** @type {Electron.MenuItemConstructorOptions[]} */
  const template = [
    ...(isMac
      ? [
          {
            label: name,
            submenu: [
              { role: 'about' },
              settingsItem(),
              updateItem(),
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [settingsItem(), isMac ? { role: 'close' } : { role: 'quit' }],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        ...(isMac
          ? [{ role: 'pasteAndMatchStyle' }, { role: 'delete' }, { role: 'selectAll' }]
          : [{ role: 'delete' }, { type: 'separator' }, { role: 'selectAll' }]),
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac
          ? [{ type: 'separator' }, { role: 'front' }, { type: 'separator' }, { role: 'window' }]
          : [{ role: 'close' }]),
      ],
    },
    {
      role: 'help',
      submenu: [
        ...(!isMac ? [updateItem(), { type: 'separator' }] : []),
        {
          label: 'Brand Kit on GitHub',
          click: () => {
            void shell.openExternal('https://github.com/keydillon2/brand-kit')
          },
        },
      ],
    },
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

module.exports = { buildMenu }
