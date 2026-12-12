package eu.docuhive.capture;

import java.util.Arrays;

final class Quality {
    static final int N = 128;
    final int[] pixels;
    final boolean blurred, glare;
    final int[] shape = new int[256];

    Quality(int[] pixels) {
        this.pixels = pixels;
        long contrast = 0;
        int clipped = 0, dark = 0;
        for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) {
            int i = y*N+x, p = pixels[i];
            shape[y/8*16+x/8] += p;
            if (p >= 253) clipped++;
            if (p < 195) dark++;
            if (x > 0 && x < N-1 && y > 0 && y < N-1) {
                int laplace = 4*p-pixels[i-1]-pixels[i+1]-pixels[i-N]-pixels[i+N];
                contrast += (long)laplace*laplace;
            }
        }
        blurred = contrast < N*N*95L;
        glare = clipped > N*N/30 && clipped < N*N*2/3 && dark > N*N/10;
    }

    boolean resembles(Quality other) {
        long distance = 0;
        for (int i=0; i<shape.length; i++) distance += Math.abs(shape[i]-other.shape[i]);
        return distance < 3L*N*N;
    }

    // Estimate a light sheet on a dark background by finding supported extrema
    // of the bright region on each diagonal. Reject tiny or ambiguous regions.
    float[] corners(int width, int height) {
        int[] rim = new int[4*N];
        for (int i=0; i<N; i++) {
            rim[i] = pixels[i];
            rim[N+i] = pixels[(N-1)*N+i];
            rim[2*N+i] = pixels[i*N];
            rim[3*N+i] = pixels[i*N+N-1];
        }
        Arrays.sort(rim);
        int threshold = Math.max(105, rim[2*N]+35);
        if (threshold > 235) return null;
        int[] best = {-999,-999,-999,-999};
        float[] p = new float[8];
        int count = 0;
        for (int y=1; y<N-1; y++) for (int x=1; x<N-1; x++) {
            int i = y*N+x;
            if (pixels[i]<threshold || pixels[i-1]<threshold || pixels[i+1]<threshold
                    || pixels[i-N]<threshold || pixels[i+N]<threshold) continue;
            count++;
            for (int k=0; k<4; k++) {
                int dx = k==0 || k==3 ? -1 : 1, dy = k<2 ? -1 : 1;
                int score = dx*x+dy*y;
                if (score <= best[k]) continue;
                best[k] = score;
                p[2*k] = Math.max(0, Math.min(N,x+.5f+dx*2))*width/N;
                p[2*k+1] = Math.max(0, Math.min(N,y+.5f+dy*2))*height/N;
            }
        }
        if (count < N*N/6 || count > N*N*.93) return null;
        float area = 0;
        for (int i=0; i<8; i+=2) {
            int b=(i+2)%8,c=(i+4)%8;
            float cross = (p[b]-p[i])*(p[c+1]-p[i+1])-(p[b+1]-p[i+1])*(p[c]-p[i]);
            if (cross < .08f*width*height) return null;
            area += p[i]*p[b+1]-p[b]*p[i+1];
        }
        return count >= .25*area*N*N/(width*height) ? p : null;
    }
}
