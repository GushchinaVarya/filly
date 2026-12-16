import { NativeModule, requireOptionalNativeModule } from 'expo';

declare class VideoEncoderModule extends NativeModule {
  // Склеивает картинки в mp4 без звука; возвращает путь готового файла.
  encode(
    imagePaths: string[],
    secondsPerImage: number,
    width: number,
    height: number,
    outputPath: string
  ): Promise<string>;

  // Накладывает на готовый mp4 музыку (зацикливая её до длины видео);
  // возвращает путь готового файла. В сборках, собранных до добавления
  // музыки, функции нет — перед вызовом проверяем typeof.
  mux(videoPath: string, audioPath: string, outputPath: string): Promise<string>;
}

// null в Expo Go: модуль есть только в development build.
export default requireOptionalNativeModule<VideoEncoderModule>('VideoEncoder');
