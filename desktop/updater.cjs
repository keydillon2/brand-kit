'use strict'

/**
 * Check for Updates against GitHub Releases for keydillon2/brand-kit.
 *
 * This app is not signed with Apple. Squirrel (electron-updater) installs by
 * replacing the app in place, and macOS blocks that for unsigned apps. So this
 * menu does not try to install an update. It looks up the latest release and,
 * when a newer one exists, offers to open the download page.
 */

const { app, dialog, BrowserWindow, shell } = require('electron')
const { compareVersions, parseVersion } = require('./version.cjs')

const RELEASES_API = 'https://api.github.com/repos/keydillon2/brand-kit/releases/latest'
const RELEASES_PAGE = 'https://github.com/keydillon2/brand-kit/releases/latest'

function parentWindow() {
  return BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || null
}

function isOurReleasePage(url) {
  try {
    const parsed = new URL(url)
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'github.com' &&
      parsed.pathname.startsWith('/keydillon2/brand-kit')
    )
  } catch {
    return false
  }
}

async function openReleasePage(url) {
  const target = isOurReleasePage(url) ? url : RELEASES_PAGE
  await shell.openExternal(target)
}

async function checkForUpdates({ silent = false } = {}) {
  const version = app.getVersion()
  const devNote = app.isPackaged
    ? ''
    : '\n\nThis copy was started from source, not from a downloaded app.'

  let response
  try {
    response = await fetch(RELEASES_API, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'BrandKit',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
    })
  } catch (error) {
    if (!silent) {
      await dialog.showMessageBox(parentWindow(), {
        type: 'error',
        title: 'Check for Updates',
        message: 'Could not reach GitHub to look for an update.',
        detail: `${error?.message || 'Check your internet connection and try again.'}${devNote}`,
        buttons: ['OK'],
      })
    }
    return { status: 'error', version }
  }

  if (response.status === 404) {
    if (!silent) {
      await dialog.showMessageBox(parentWindow(), {
        type: 'info',
        title: 'Check for Updates',
        message: 'No download has been published yet.',
        detail: `Brand Kit ${version} is running. The releases page does not have a Mac download yet.${devNote}`,
        buttons: ['OK'],
      })
    }
    return { status: 'none', version }
  }

  if (!response.ok) {
    if (!silent) {
      await dialog.showMessageBox(parentWindow(), {
        type: 'error',
        title: 'Check for Updates',
        message: 'Could not look up the latest download.',
        detail: `GitHub responded with ${response.status}.${devNote}`,
        buttons: ['OK'],
      })
    }
    return { status: 'error', version }
  }

  const data = await response.json().catch(() => null)
  const latest = parseVersion(data?.tag_name)
  const page = typeof data?.html_url === 'string' ? data.html_url : RELEASES_PAGE
  if (!latest) {
    if (!silent) {
      await dialog.showMessageBox(parentWindow(), {
        type: 'info',
        title: 'Check for Updates',
        message: 'No download has been published yet.',
        detail: devNote.trim(),
        buttons: ['OK'],
      })
    }
    return { status: 'none', version }
  }

  const latestLabel = latest.join('.')
  if (compareVersions(latestLabel, version) > 0) {
    const { response: choice } = await dialog.showMessageBox(parentWindow(), {
      type: 'info',
      title: 'Update Available',
      message: `Brand Kit ${latestLabel} is available.`,
      detail:
        `You are using ${version}. This app is not signed with Apple, so it cannot install the update by itself. Open the download page and install the new version yourself.${devNote}`,
      buttons: ['Open download page', 'Later'],
      defaultId: 0,
      cancelId: 1,
    })
    if (choice === 0) await openReleasePage(page)
    return { status: 'available', version, latest: latestLabel }
  }

  if (!silent) {
    await dialog.showMessageBox(parentWindow(), {
      type: 'info',
      title: 'You’re Up to Date',
      message: `Brand Kit ${version} is the latest version.`,
      detail: devNote.trim() || undefined,
      buttons: ['OK'],
    })
  }
  return { status: 'current', version, latest: latestLabel }
}

module.exports = {
  checkForUpdates,
  isOurReleasePage,
}
