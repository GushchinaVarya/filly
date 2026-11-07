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
}

// null в Expo Go: модуль есть только в development build.
export default requireOptionalNativeModule<VideoEncoderModule>('VideoEncoder');
