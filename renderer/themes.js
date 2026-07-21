'use strict'

/* 개발자들이 즐겨 쓰는 에디터 테마들의 대표 색상 추출.
   토큰: paper(본문 배경) ink(글자) muted(보조 글자) line(경계선)
         sidebar(사이드바 배경) accent(강조) sel(선택 배경)
         hover(항목 위에 올렸을 때) faint(플레이스홀더) danger(삭제) */
window.THEMES = {
  paper: {
    name: '기본 (종이)',
    scheme: 'light',
    colors: {
      paper: '#faf8f3', ink: '#2b2723', muted: '#9a9184', line: '#e8e2d6',
      sidebar: '#f2eee5', accent: '#7a6f5d', sel: '#efe7d4',
      hover: '#ece7db', faint: '#cfc7b8', danger: '#b4483c'
    }
  },
  'solarized-light': {
    name: 'Solarized Light',
    scheme: 'light',
    colors: {
      paper: '#fdf6e3', ink: '#586e75', muted: '#93a1a1', line: '#e6dfc8',
      sidebar: '#eee8d5', accent: '#268bd2', sel: '#e5ddc0',
      hover: '#e9e2ca', faint: '#c0b697', danger: '#dc322f'
    }
  },
  'solarized-dark': {
    name: 'Solarized Dark',
    scheme: 'dark',
    colors: {
      paper: '#002b36', ink: '#93a1a1', muted: '#586e75', line: '#0a3f4d',
      sidebar: '#073642', accent: '#268bd2', sel: '#0d4a59',
      hover: '#09404e', faint: '#3f5a63', danger: '#dc322f'
    }
  },
  dracula: {
    name: 'Dracula',
    scheme: 'dark',
    colors: {
      paper: '#282a36', ink: '#f8f8f2', muted: '#6272a4', line: '#343646',
      sidebar: '#21222c', accent: '#bd93f9', sel: '#44475a',
      hover: '#3a3d4d', faint: '#55596e', danger: '#ff5555'
    }
  },
  nord: {
    name: 'Nord',
    scheme: 'dark',
    colors: {
      paper: '#2e3440', ink: '#d8dee9', muted: '#81899e', line: '#3b4252',
      sidebar: '#272c36', accent: '#88c0d0', sel: '#434c5e',
      hover: '#3b4252', faint: '#4c566a', danger: '#bf616a'
    }
  },
  'gruvbox-dark': {
    name: 'Gruvbox Dark',
    scheme: 'dark',
    colors: {
      paper: '#282828', ink: '#ebdbb2', muted: '#928374', line: '#3c3836',
      sidebar: '#1d2021', accent: '#d79921', sel: '#504945',
      hover: '#3c3836', faint: '#665c54', danger: '#fb4934'
    }
  },
  'gruvbox-light': {
    name: 'Gruvbox Light',
    scheme: 'light',
    colors: {
      paper: '#fbf1c7', ink: '#3c3836', muted: '#928374', line: '#ebdbb2',
      sidebar: '#f2e5bc', accent: '#b57614', sel: '#e0d5ae',
      hover: '#f2e8c4', faint: '#bdae93', danger: '#cc241d'
    }
  },
  'one-dark': {
    name: 'One Dark',
    scheme: 'dark',
    colors: {
      paper: '#282c34', ink: '#abb2bf', muted: '#5c6370', line: '#3e4451',
      sidebar: '#21252b', accent: '#61afef', sel: '#3e4451',
      hover: '#333842', faint: '#4b5263', danger: '#e06c75'
    }
  },
  monokai: {
    name: 'Monokai',
    scheme: 'dark',
    colors: {
      paper: '#272822', ink: '#f8f8f2', muted: '#75715e', line: '#3e3d32',
      sidebar: '#1e1f1c', accent: '#a6e22e', sel: '#49483e',
      hover: '#3e3d32', faint: '#57584f', danger: '#f92672'
    }
  },
  'tokyo-night': {
    name: 'Tokyo Night',
    scheme: 'dark',
    colors: {
      paper: '#1a1b26', ink: '#a9b1d6', muted: '#565f89', line: '#292e42',
      sidebar: '#16161e', accent: '#7aa2f7', sel: '#2e3c64',
      hover: '#232637', faint: '#414868', danger: '#f7768e'
    }
  },
  'catppuccin-latte': {
    name: 'Catppuccin Latte',
    scheme: 'light',
    colors: {
      paper: '#eff1f5', ink: '#4c4f69', muted: '#8c8fa1', line: '#dce0e8',
      sidebar: '#e6e9ef', accent: '#8839ef', sel: '#ccd0da',
      hover: '#e2e6ee', faint: '#b5b8c9', danger: '#d20f39'
    }
  },
  'catppuccin-mocha': {
    name: 'Catppuccin Mocha',
    scheme: 'dark',
    colors: {
      paper: '#1e1e2e', ink: '#cdd6f4', muted: '#6c7086', line: '#313244',
      sidebar: '#181825', accent: '#cba6f7', sel: '#45475a',
      hover: '#313244', faint: '#585b70', danger: '#f38ba8'
    }
  },
  'github-light': {
    name: 'GitHub Light',
    scheme: 'light',
    colors: {
      paper: '#ffffff', ink: '#1f2328', muted: '#656d76', line: '#d0d7de',
      sidebar: '#f6f8fa', accent: '#0969da', sel: '#ddf4ff',
      hover: '#f3f4f6', faint: '#b1b8c0', danger: '#cf222e'
    }
  },
  'rose-pine': {
    name: 'Rosé Pine',
    scheme: 'dark',
    colors: {
      paper: '#191724', ink: '#e0def4', muted: '#6e6a86', line: '#26233a',
      sidebar: '#1f1d2e', accent: '#ebbcba', sel: '#403d52',
      hover: '#26233a', faint: '#524f67', danger: '#eb6f92'
    }
  }
}
