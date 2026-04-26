<template>
  <div
    class="song-importer"
    :class="{ dragging }"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="onDrop"
  >
    <div class="inner">
      <div class="icon">🎵</div>
      <p class="hint">拖拽音频文件到此处</p>
      <p class="sub">支持 MP3 / WAV / FLAC / M4A / KGG / KGMA</p>
      <button @click="pickFile">选择文件</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const emit = defineEmits<{
  import: [filePath: string]
}>()

const dragging = ref(false)

async function pickFile() {
  try {
    const result = await window.electronAPI.openFileDialog({
      filters: [
        { name: '音频文件', extensions: ['mp3', 'wav', 'flac', 'm4a', 'kgg', 'kgma'] },
        { name: '所有文件', extensions: ['*'] }
      ],
      properties: ['openFile']
    })
    if (!result.canceled && result.filePaths.length > 0) {
      emit('import', result.filePaths[0])
    }
  } catch (e) {
    console.error('[SongImporter] openFileDialog failed:', e)
  }
}

function onDrop(e: DragEvent) {
  dragging.value = false
  const files = e.dataTransfer?.files
  if (files && files.length > 0) {
    const file = files[0]
    const ext = file.name.split('.').pop()?.toLowerCase()
    if (['mp3', 'wav', 'flac', 'm4a', 'kgg', 'kgma'].includes(ext || '')) {
      // In Electron, dataTransfer files may have path property
      const path = (file as any).path || file.name
      emit('import', path)
    } else {
      alert('不支持的文件格式')
    }
  }
}
</script>

<style scoped>
.song-importer {
  border: 2px dashed #3a3a3e;
  border-radius: 12px;
  padding: 40px;
  text-align: center;
  transition: all 0.2s;
}
.song-importer.dragging {
  border-color: #2d6cdf;
  background: rgba(45, 108, 223, 0.05);
}
.inner {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}
.icon {
  font-size: 40px;
  opacity: 0.6;
}
.hint {
  margin: 0;
  font-size: 16px;
  font-weight: 500;
}
.sub {
  margin: 0;
  font-size: 13px;
  color: #666;
}
button {
  margin-top: 10px;
  background: #2d6cdf;
  color: #fff;
  border: none;
  border-radius: 6px;
  padding: 8px 20px;
  font-size: 14px;
  cursor: pointer;
}
button:hover {
  background: #3a7eef;
}
</style>
