/** Where the theme choice is kept, and the script that applies it before the first paint. */
export const THEME_KEY = "wirelab-theme";

export const THEME_SCRIPT = `(function(){var t="system";try{t=localStorage.getItem("${THEME_KEY}")||t}catch(e){}if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t})()`;
